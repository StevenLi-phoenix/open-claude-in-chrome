#!/usr/bin/env node
//
// Cancellation and long waits across the bridge.
//
// The REAL native-host.js (driven by a fake extension speaking Chrome's native messaging
// framing) and the REAL tool-runtime.js, on a scratch pipe. wait_for can block for most of
// an hour, so three things have to hold: its request is given that long, a caller that
// stops waiting gets the extension told (`tool_cancel`), and so does a session that dies.
//
// Run: node host/test/cancel.test.mjs

import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PIPE =
  process.platform === "win32"
    ? `\\\\.\\pipe\\ocic-cancel-${process.pid}`
    : path.join(os.tmpdir(), `ocic-cancel-${process.pid}.sock`);
process.env.OCIC_PIPE = PIPE;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (ok, label, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}${ok ? "" : `\n      ${detail}`}`);
  if (!ok) failed++;
};
async function until(fn, label, timeoutMs = 5000) {
  const start = Date.now();
  while (!(await fn())) {
    if (Date.now() - start > timeoutMs) throw new Error(`timed out: ${label}`);
    await sleep(25);
  }
}

// --- fake extension: owns the native host's stdio, records what the host sends it ---
const host = spawn(process.execPath, [path.join(HERE, "..", "native-host.js")], {
  env: { ...process.env, OCIC_PIPE: PIPE },
  stdio: ["pipe", "pipe", "pipe"]
});
const fromHost = [];
let buf = Buffer.alloc(0);
host.stdout.on("data", (chunk) => {
  buf = Buffer.concat([buf, chunk]);
  while (buf.length >= 4) {
    const len = buf.readUInt32LE(0);
    if (buf.length < 4 + len) break;
    fromHost.push(JSON.parse(buf.subarray(4, 4 + len).toString("utf-8")));
    buf = buf.subarray(4 + len);
  }
});
function toHost(msg) {
  const body = Buffer.from(JSON.stringify(msg), "utf-8");
  const header = Buffer.alloc(4);
  header.writeUInt32LE(body.length, 0);
  host.stdin.write(Buffer.concat([header, body]));
}
const requests = (tool) => fromHost.filter((m) => m.type === "tool_request" && m.tool === tool);
const cancels = (id) => fromHost.filter((m) => m.type === "tool_cancel" && m.id === id);

try {
  const { init, callTool, shutdown, requestTimeoutMs } = await import("../tool-runtime.js");

  console.log("== how long a request may take ==");
  check(requestTimeoutMs("navigate", { url: "x" }) === 60_000, "an ordinary tool: 60 s");
  check(requestTimeoutMs("wait_for", {}) === 330_000, "wait_for: its default 270 s on top", String(requestTimeoutMs("wait_for", {})));
  check(requestTimeoutMs("wait_for", { timeout: 1200 }) === 1_260_000, "wait_for: the timeout it was given on top");
  check(requestTimeoutMs("wait_for", { timeout: 99999 }) === 3_360_000, "wait_for: capped at the 3300 s maximum");
  check(
    requestTimeoutMs("browser_batch", {
      actions: [
        { name: "navigate", input: {} },
        { name: "wait_for", input: { timeout: 30 } },
        { name: "wait_for", input: {} }
      ]
    }) === 360_000,
    "browser_batch: the sum over its wait_for actions on top"
  );

  // Join only once the host is listening: a call made while the first connect is still
  // failing is answered "not connected" straight away.
  if (process.platform !== "win32") await until(() => fs.existsSync(PIPE), "the host claiming the bridge");
  await init();
  await sleep(300);

  console.log("== a caller that stops waiting ==");
  const controller = new AbortController();
  const pending = callTool("wait_for", { tabId: 1, text: "0" }, { signal: controller.signal });
  await until(() => requests("wait_for").length === 1, "the request reaching the extension");
  const sent = requests("wait_for")[0];
  check(cancels(sent.id).length === 0, "nothing is cancelled while the caller waits");
  controller.abort();
  const reply = await pending;
  check(/wait_for was cancelled/.test(reply.content[0].text), "the caller is told the call was cancelled", JSON.stringify(reply));
  await until(() => cancels(sent.id).length === 1, "tool_cancel reaching the extension");
  check(true, "the extension is told to stop, by the id it was given");
  // The extension's late reply for a cancelled request has nowhere to go and must not crash.
  toHost({ id: sent.id, type: "tool_response", result: "late" });

  console.log("== a signal that is already aborted ==");
  const before = requests("wait_for").length;
  const dead = await callTool("wait_for", { tabId: 1, text: "0" }, { signal: AbortSignal.abort() });
  await sleep(150);
  check(/was cancelled/.test(dead.content[0].text) && requests("wait_for").length === before, "the request is never sent", JSON.stringify(dead));

  console.log("== an ordinary call still round-trips ==");
  const normal = callTool("navigate", { tabId: 1, url: "https://example.com" });
  await until(() => requests("navigate").length === 1, "navigate reaching the extension");
  toHost({ id: requests("navigate")[0].id, type: "tool_response", result: "Navigated" });
  check((await normal).content[0].text === "Navigated", "reply routed back");

  console.log("== a session that dies mid-call ==");
  // A second client, raw, so it can vanish with a request in flight.
  const session = net.createConnection(PIPE);
  await new Promise((r) => session.on("connect", r));
  session.write(JSON.stringify({ type: "client_hello" }) + "\n");
  session.write(JSON.stringify({ id: "7", type: "tool_request", tool: "wait_for", args: { tabId: 2, text: "0" } }) + "\n");
  await until(() => requests("wait_for").some((m) => m.args.tabId === 2), "the second session's request");
  const orphan = requests("wait_for").find((m) => m.args.tabId === 2);
  session.destroy();
  await until(() => cancels(orphan.id).length === 1, "tool_cancel for the dead session's request");
  check(true, "its in-flight request is cancelled in the extension");

  shutdown();
} catch (err) {
  check(false, "ran to the end", err.stack);
} finally {
  host.kill();
}

console.log(failed ? `\n${failed} FAILED` : "\nall passed");
process.exit(failed ? 1 : 0);
