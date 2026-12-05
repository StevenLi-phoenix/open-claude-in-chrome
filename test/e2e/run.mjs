// End-to-end: the real extension in an isolated Chrome for Testing, driven through the real
// MCP server (host/mcp-server.js) and native host (host/native-host.js).
//
//   node test/e2e/run.mjs              # headless (default)
//   OCIC_E2E_HEADFUL=1 node test/e2e/run.mjs
//
// Needs the Chrome for Testing build that Playwright installs (see CHROME below, override with
// OCIC_E2E_CHROME). Everything lives in a scratch directory: its own profile, native-messaging
// manifest and unix socket, so the browser you normally use is never touched.

import { spawn, execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const requireHost = createRequire(path.join(root, "host/package.json"));
const { Client } = await import(requireHost.resolve("@modelcontextprotocol/sdk/client/index.js"));
const { StdioClientTransport } = await import(requireHost.resolve("@modelcontextprotocol/sdk/client/stdio.js"));

const CHROME =
  process.env.OCIC_E2E_CHROME ||
  path.join(os.homedir(), "Library/Caches/ms-playwright/chromium-1243/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing");
if (!fs.existsSync(CHROME)) {
  console.error(`Chrome for Testing not found at ${CHROME}\nset OCIC_E2E_CHROME to a Chrome/Chromium binary`);
  process.exit(2);
}

const scratch = fs.mkdtempSync(path.join("/tmp", "ocic-e2e-"));
const extDir = path.join(root, "extension");
const profile = path.join(scratch, "profile");
const sock = path.join(scratch, "b.sock");
const children = [];
let fail = 0;
const check = (ok, label, detail = "") => {
  console.log(`${ok ? "  PASS" : "  FAIL"} ${label}${ok ? "" : `\n      ${String(detail).slice(0, 600)}`}`);
  if (!ok) fail++;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// --- the page the browser is pointed at ---------------------------------------------------
const PAGE = `<!doctype html><html><head><title>OCIC E2E</title></head><body>
<h1 id="h">Hello E2E</h1>
<form id="f" onsubmit="return false">
  <label>Name <input id="name" name="name" type="text" placeholder="your name"></label>
  <label>Secret <input id="pw" name="pw" type="password" value="hunter2-secret"></label>
  <label>Color <select id="color"><option value="r">Red</option><option value="g">Green</option></select></label>
  <label><input id="agree" type="checkbox"> Agree</label>
  <button id="go" type="button" onclick="document.getElementById('out').textContent='clicked'">Submit order</button>
</form>
<a id="next" href="/other">Go to other page</a>
<p id="out">idle</p>
<input id="up" type="file">
<script>
  console.log("e2e-ready", location.pathname);
  console.error("e2e-error-marker");
  fetch("/api/ping?token=abc123def456ghi789").catch(() => {});
  window.__dirty = false;
  addEventListener("beforeunload", (e) => { if (window.__dirty) { e.preventDefault(); e.returnValue = ""; } });
</script></body></html>`;
const server = http.createServer((req, res) => {
  if (req.url.startsWith("/api/ping")) { res.writeHead(200, { "content-type": "application/json" }); return res.end('{"ok":true}'); }
  res.writeHead(200, { "content-type": "text/html" });
  res.end(req.url.startsWith("/other") ? "<title>Other</title><h1>Other page</h1>" : PAGE);
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}`;

// --- extension id, native messaging manifest, browser --------------------------------------
const id = [...createHash("sha256").update(fs.realpathSync(extDir)).digest("hex").slice(0, 32)]
  .map((c) => String.fromCharCode(97 + parseInt(c, 16))).join("");
const wrapper = path.join(scratch, "native-host.sh");
const hostLog = path.join(scratch, "native-host.log");
fs.writeFileSync(wrapper, `#!/bin/sh\nexport OCIC_PIPE=${JSON.stringify(sock)}\nexec ${JSON.stringify(process.execPath)} ${JSON.stringify(path.join(root, "host/native-host.js"))} "$@" 2>>${JSON.stringify(hostLog)}\n`, { mode: 0o755 });
const nmDir = path.join(profile, "NativeMessagingHosts");
fs.mkdirSync(nmDir, { recursive: true });
fs.writeFileSync(path.join(nmDir, "com.anthropic.open_claude_in_chrome.json"), JSON.stringify({
  name: "com.anthropic.open_claude_in_chrome", description: "ocic e2e", path: wrapper, type: "stdio",
  allowed_origins: [`chrome-extension://${id}/`],
}));

const chrome = spawn(CHROME, [
  `--user-data-dir=${profile}`, "--no-first-run", "--no-default-browser-check", "--remote-debugging-port=0",
  // Never the login keychain: without these macOS asks the person at the machine for their
  // keychain password ("Chromium Safe Storage"), and the browser stalls until they answer.
  "--use-mock-keychain", "--password-store=basic",
  `--disable-extensions-except=${extDir}`, `--load-extension=${extDir}`,
  ...(process.env.OCIC_E2E_HEADFUL ? [] : ["--headless=new"]), "about:blank",
], { stdio: "ignore" });
children.push(chrome);

let client, transport;
async function cleanup() {
  try { await client?.close(); } catch {}
  for (const c of children) if (c.pid && c.exitCode === null) { try { process.kill(c.pid, "SIGTERM"); } catch {} }
  server.close();
  await sleep(500);
  for (const c of children) if (c.pid && c.exitCode === null) { try { process.kill(c.pid, "SIGKILL"); } catch {} }
  if (!process.env.OCIC_E2E_KEEP) fs.rmSync(scratch, { recursive: true, force: true });
}
process.on("SIGINT", async () => { await cleanup(); process.exit(130); });

// --- MCP client ------------------------------------------------------------------------------
transport = new StdioClientTransport({
  command: process.execPath, args: [path.join(root, "host/mcp-server.js")],
  env: { ...process.env, OCIC_PIPE: sock }, stderr: "pipe",
});
let mcpLog = "";
transport.stderr?.on("data", (d) => { mcpLog += d; });
client = new Client({ name: "ocic-e2e", version: "1.0.0" });
await client.connect(transport);

const text = (r) => (r.content ?? []).map((b) => (b.type === "text" ? b.text : `[${b.type}]`)).join("\n");
async function call(name, args = {}) {
  const r = await client.callTool({ name, arguments: args }, undefined, { timeout: 90000 });
  return { text: text(r), isError: Boolean(r.isError), raw: r };
}

try {
  console.log(`extension id ${id}\nbrowser ${path.basename(CHROME)} (isolated profile ${profile})`);
  // The extension connects its native host on its own (Chrome starts the host process, which
  // owns the socket); wait for that, then for a tool call to go through.
  const t0 = Date.now();
  while (!fs.existsSync(sock) && Date.now() - t0 < 60000) await sleep(250);
  console.log(`native host ${fs.existsSync(sock) ? `up after ${Date.now() - t0} ms` : "NOT started within 60 s"}`);
  let ctx;
  for (let i = 0; i < 60; i++) {
    try { ctx = await call("tabs_context_mcp", { createIfEmpty: true }); if (!ctx.isError) break; } catch {}
    await sleep(1000);
  }
  console.log("== tabs ==");
  check(ctx && !ctx.isError && /"tabGroupId"/.test(ctx.text), "tabs_context_mcp (createIfEmpty) creates the group", ctx?.text);
  const tabId = Number(/"tabId":(\d+)/.exec(ctx.text)?.[1]);
  check(Number.isInteger(tabId), "the group has a tab", ctx?.text);

  console.log("== navigate ==");
  let r = await call("navigate", { tabId, url: `${base}/` });
  check(!r.isError && r.text.startsWith(`Navigated to ${base}/`), "navigate", r.text);

  console.log("== read_page / find / form_input ==");
  r = await call("read_page", { tabId, filter: "interactive" });
  check(/textbox "your name"|textbox.*name/i.test(r.text) && /button "Submit order"/.test(r.text), "read_page lists the controls", r.text);
  check(!r.text.includes("hunter2-secret"), "a password field's value is not in read_page", r.text);
  const nameRef = /textbox[^\n]*\[(ref_\d+)\]/.exec(r.text)?.[1] ?? /\[(ref_\d+)\][^\n]*textbox/.exec(r.text)?.[1];
  check(Boolean(nameRef), "the name field has a ref", r.text);
  r = await call("form_input", { tabId, ref: nameRef, value: "Ada" });
  check(!r.isError && /Ada/.test(r.text), "form_input fills the field", r.text);
  r = await call("find", { tabId, query: "Submit order button" });
  check(!r.isError && /Submit order/.test(r.text), "find locates the button", r.text);
  r = await call("get_page_text", { tabId });
  check(!r.isError && r.text.includes("Hello E2E") && r.text.includes("Go to other page"), "get_page_text", r.text);

  console.log("== javascript_tool ==");
  r = await call("javascript_tool", { tabId, action: "javascript_exec", text: "document.getElementById('name').value + ':' + document.title" });
  check(r.text.startsWith("Ada:OCIC E2E"), "javascript_tool sees what form_input typed", r.text);
  r = await call("javascript_tool", { tabId, action: "javascript_exec", text: "await new Promise(r => setTimeout(r, 50)); 6 * 7" });
  check(r.text.startsWith("42"), "top-level await", r.text);
  r = await call("javascript_tool", { tabId, action: "javascript_exec", text: "throw new Error('boom')" });
  check(r.isError && /boom/.test(r.text), "a thrown error is reported", r.text);

  console.log("== console / network ==");
  r = await call("read_console_messages", { tabId, pattern: "e2e-" });
  check(/e2e-ready/.test(r.text) && /e2e-error-marker/.test(r.text), "console messages are captured from the first call", r.text);
  r = await call("read_network_requests", { tabId, urlPattern: "/api/ping" });
  check(/\/api\/ping/.test(r.text) && !r.text.includes("abc123def456ghi789"), "network request captured, token redacted", r.text);

  console.log("== resize_window ==");
  r = await call("resize_window", { tabId, width: 900, height: 700 });
  check(!r.isError && /Successfully resized window containing tab/.test(r.text), "resize_window", r.text);

  console.log("== computer (the repo's own input layer, over the official refs) ==");
  r = await call("find", { tabId, query: "Submit order button" });
  const btnRef = /\[?(ref_\d+)\]?/.exec(r.text)?.[1];
  check(Boolean(btnRef), "find returns a ref for the button", r.text);
  r = await call("computer", { tabId, action: "left_click", ref: btnRef });
  check(!r.isError && /Clicked/.test(r.text), "computer clicks an element by ref", r.text);
  r = await call("javascript_tool", { tabId, action: "javascript_exec", text: "document.getElementById('out').textContent" });
  check(r.text.startsWith("clicked"), "the click reached the page", r.text);
  r = await call("computer", { tabId, action: "screenshot" });
  check(!r.isError && r.raw.content.some((b) => b.type === "image"), "computer screenshot returns an image", r.text);

  console.log("== Leave site? ==");
  // Chrome only shows a beforeunload prompt (and only keeps history entries "back" will land on)
  // for a page that has had a user gesture: the click above is that gesture.
  await call("javascript_tool", { tabId, action: "javascript_exec", text: "window.__dirty = true" });
  r = await call("navigate", { tabId, url: `${base}/other` });
  check(r.isError && /Leave site\?/.test(r.text), "an unsaved-changes dialog blocks the navigation (no hang)", r.text);
  r = await call("navigate", { tabId, url: `${base}/other`, force: true });
  check(!r.isError && /Navigated to/.test(r.text), "force: true goes through", r.text);

  console.log("== browser_batch ==");
  r = await call("browser_batch", { actions: [
    { name: "navigate", input: { tabId, url: `${base}/` } },
    { name: "javascript_tool", input: { action: "javascript_exec", text: "document.title", tabId } },
    { name: "computer", input: { action: "screenshot", tabId } },
  ] });
  check(!r.isError && /\[navigate\] Navigated to/.test(r.text) && /\[javascript_tool:javascript_exec\] OCIC E2E/.test(r.text) && /\[computer:screenshot\]/.test(r.text) && r.raw.content.some((b) => b.type === "image"), "three actions in one call, the screenshot interleaved", r.text);
  r = await call("browser_batch", { actions: [
    { name: "javascript_tool", input: { action: "javascript_exec", text: "throw new Error('batch-boom')", tabId } },
    { name: "navigate", input: { tabId, url: `${base}/other` } },
  ] });
  check(r.isError && /actions\[0\] \(javascript_tool:javascript_exec\) failed: .*batch-boom.*0 completed, 1 remaining/s.test(r.text), "the first error stops the batch", r.text);
  r = await call("javascript_tool", { tabId, action: "javascript_exec", text: "location.pathname" });
  check(r.text.startsWith("/"), "the action after the error did not run", r.text);
  check(!/other/.test(r.text.split("\n")[0]), "still on the first page", r.text);

  console.log("== wait_for ==");
  const js = (code) => call("javascript_tool", { tabId, action: "javascript_exec", text: code });
  await js(`document.body.insertAdjacentHTML("beforeend", '<ul id="chat"><li data-id="1">old</li></ul><p id="status">Building</p>');
    setTimeout(() => document.getElementById("chat").insertAdjacentHTML("beforeend", '<li data-id="2">hello from e2e</li>'), 2500); "armed"`);
  const newMessages = `[...document.querySelectorAll("#chat li")].filter((li) => Number(li.dataset.id) > 1).map((li) => li.textContent)`;
  let started = Date.now();
  r = await call("wait_for", { tabId, text: newMessages, interval: 0.25 });
  check(!r.isError && /^Returned after \d+ s:\n/.test(r.text) && r.text.includes("hello from e2e") && !r.text.includes("old") && Date.now() - started >= 2000,
    "returns the new message once it is on the page, not before", `${Date.now() - started} ms: ${r.text}`);
  check(!r.text.includes("Tab Context"), "the reply carries no tab context", r.text);
  started = Date.now();
  r = await call("wait_for", { tabId, text: `document.querySelector("#never")`, timeout: 2 });
  check(!r.isError && r.text.startsWith("Timed out after 2 s: the result was still empty (null)"), "a timeout is reported, and is not an error", r.text);
  await js(`setTimeout(() => { document.getElementById("status").textContent = "Done"; }, 1500); "armed"`);
  r = await call("wait_for", { tabId, text: `document.getElementById("status").textContent`, until: "changed" });
  check(!r.isError && /^Changed after \d+ s\.\nBefore: Building\nNow:\nDone/.test(r.text), "until: changed returns both values", r.text);
  r = await call("wait_for", { tabId, text: "nope.nope" });
  check(r.isError && /nope is not defined/.test(r.text) && /nothing was waited for/.test(r.text), "code that throws ends the wait at once", r.text);
  r = await call("browser_batch", { actions: [
    { name: "javascript_tool", input: { action: "javascript_exec", tabId, text: `setTimeout(() => { document.getElementById("out").textContent = "order placed"; }, 1200); "armed"` } },
    { name: "wait_for", input: { tabId, text: `document.getElementById("out").textContent === "order placed" && "seen"` } },
    { name: "javascript_tool", input: { action: "javascript_exec", tabId, text: `document.getElementById("out").textContent` } },
  ] });
  check(!r.isError && /\[wait_for\] Returned after \d+ s:\nseen/.test(r.text) && /\[javascript_tool:javascript_exec\] order placed/.test(r.text), "as a browser_batch action, between two others", r.text);

  // The caller gives up (the user presses Esc): the extension has to stop checking the page.
  const giveUp = new AbortController();
  const abandoned = client.callTool({ name: "wait_for", arguments: { tabId, text: "window.__never", timeout: 300 } }, undefined, { signal: giveUp.signal, timeout: 400000 }).catch((e) => e);
  await sleep(1500);
  giveUp.abort();
  await abandoned;
  await sleep(1000);
  r = await call("debug", { kind: "wait", limit: 3 });
  check(/cancelled after \d+ s/.test(r.text.split("\n").filter((l) => /wait/.test(l)).at(-1) ?? ""), "a cancelled call stops the checks in the extension", r.text);

  // What the tool is for: a wait that outlasts javascript_tool's 40 s and the bridge's 60 s.
  if (process.env.OCIC_E2E_SKIP_LONG) {
    console.log("  SKIP the 65 s wait (OCIC_E2E_SKIP_LONG)");
  } else {
    await js(`setTimeout(() => { window.__late = "arrived late"; }, 65000); "armed"`);
    let progress = 0;
    started = Date.now();
    const long = await client.callTool({ name: "wait_for", arguments: { tabId, text: "window.__late", timeout: 120 } }, undefined, { timeout: 150000, onprogress: () => progress++ });
    const took = Date.now() - started;
    check(!long.isError && /^Returned after 1 min \d+ s:\narrived late/.test(text(long)) && took >= 64000 && took < 80000, "one call waits 65 s for its result", `${took} ms: ${text(long)}`);
    check(progress >= 2, "and reports progress meanwhile, so the client keeps waiting", `${progress} progress notifications`);
  }

  console.log("== back / tabs ==");
  r = await call("navigate", { tabId, url: "back" });
  check(!r.isError && /Navigated back/.test(r.text), "back", r.text);
  r = await call("tabs_create_mcp");
  const newId = Number(/Tab ID: (\d+)/.exec(r.text)?.[1]);
  check(!r.isError && Number.isInteger(newId), "tabs_create_mcp", r.text);
  r = await call("tabs_close_mcp", { tabId: newId });
  check(!r.isError && /Closed tab/.test(r.text), "tabs_close_mcp", r.text);
} catch (e) {
  fail++;
  console.log(`  FAIL harness: ${e.stack || e}`);
} finally {
  if (fail && fs.existsSync(hostLog)) console.log(`\nnative host log:\n${fs.readFileSync(hostLog, "utf8").slice(-1500)}\nmcp server log:\n${mcpLog.slice(-1500)}`);
  await cleanup();
}
console.log(fail ? `\n${fail} FAILED` : "\nall passed");
process.exit(fail ? 1 : 0);
