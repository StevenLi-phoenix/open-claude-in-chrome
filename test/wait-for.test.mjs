// wait_for (extension/wait-for.js): the polling loop over a scripted evaluate and a fake
// clock, then the same loop over the official javascript_tool with a scripted Runtime.evaluate,
// and as a browser_batch action.
//
//   node test/wait-for.test.mjs

import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const tabs = new Map([[7, { id: 7, groupId: 1, windowId: 5, title: "Chat", url: "https://chat.test/room" }]]);
globalThis.chrome = {
  runtime: {},
  debugger: { onEvent: { addListener() {} }, onDetach: { addListener() {} } },
  tabs: {
    get: async (id) => { if (!tabs.has(id)) throw new Error(`No tab with id: ${id}`); return tabs.get(id); },
    query: async ({ groupId }) => [...tabs.values()].filter((t) => t.groupId === groupId),
  },
};

const { waitFor, isEmptyOutput, WAIT_FOR_LIMITS, WAIT_FOR_SCHEMA } = await import("../extension/wait-for.js");

let fail = 0;
const check = (ok, label, detail = "") => {
  console.log(`${ok ? "  PASS" : "  FAIL"} ${label}${ok ? "" : `\n      ${detail}`}`);
  if (!ok) fail++;
};

// A clock that only moves when the loop sleeps, so an hour of waiting runs in a millisecond.
function harness(outputs) {
  let t = 0;
  const seen = [];
  const sleeps = [];
  const controller = new AbortController();
  let i = 0;
  const evaluate = async (args) => {
    seen.push(args);
    const next = outputs[Math.min(i++, outputs.length - 1)];
    return typeof next === "function" ? next() : typeof next === "string" ? { output: next } : next;
  };
  const options = {
    now: () => t,
    sleep: async (ms) => { sleeps.push(ms); t += ms; },
    signal: controller.signal,
    log: () => {},
  };
  return { evaluate, options, seen, sleeps, controller, advance: (ms) => { t += ms; } };
}

console.log("== what counts as nothing yet ==");
for (const empty of ["", "undefined", "null", "false", "0", "NaN", "[]", "{}", " [] \n"])
  check(isEmptyOutput(empty), `${JSON.stringify(empty)} is empty`);
for (const full of ["true", "1", "hello", '["a"]', '{\n  "msgs": []\n}', "Array(2)", "00"])
  check(!isEmptyOutput(full), `${JSON.stringify(full)} is a result`);

console.log("== until: non_empty ==");
let h = harness(["[]", "[]", "[]", '[\n  "hi"\n]']);
let r = await waitFor({ tabId: 7, text: "newMessages()" }, h.evaluate, h.options);
check(r.output === 'Returned after 3 s:\n[\n  "hi"\n]', "returns the first non-empty result, with how long it took", JSON.stringify(r));
check(h.seen.length === 4 && h.sleeps.every((ms) => ms === 1000), "one check a second by default", JSON.stringify(h.sleeps));
check(h.seen.every((a) => a.action === "javascript_exec" && a.tabId === 7 && a.text === "newMessages()"), "each check is a javascript_tool call with the caller's code", JSON.stringify(h.seen[0]));

h = harness(["true"]);
r = await waitFor({ tabId: 7, text: "ready" }, h.evaluate, h.options);
check(r.output === "Returned after 0 s:\ntrue" && h.sleeps.length === 0, "a condition that already holds returns at once", JSON.stringify(r));

console.log("== timeout ==");
h = harness(["[]"]);
r = await waitFor({ tabId: 7, text: "x", timeout: 5 }, h.evaluate, h.options);
check(!r.error && r.output.startsWith("Timed out after 5 s: the result was still empty ([])") && r.output.endsWith("Call wait_for again to keep waiting."), "says it timed out, without being an error", JSON.stringify(r));
check(h.seen.length === 6, "checked once more at the deadline", String(h.seen.length));

h = harness(["null"]);
r = await waitFor({ tabId: 7, text: "x" }, h.evaluate, h.options);
check(r.output.startsWith("Timed out after 4 min 30 s") && h.seen.length === 271, "the default timeout is 270 s", r.output);

h = harness(["null"]);
r = await waitFor({ tabId: 7, text: "x", timeout: 99999, interval: 300 }, h.evaluate, h.options);
check(r.output.startsWith("Timed out after 55 min 0 s") && h.seen.length === 12, "the timeout is capped at 3300 s", `${r.output} / ${h.seen.length}`);

h = harness(["null"]);
r = await waitFor({ tabId: 7, text: "x", timeout: 10, interval: 4 }, h.evaluate, h.options);
check(JSON.stringify(h.sleeps) === "[4000,4000,2000]", "interval is honoured, and the last sleep ends on the deadline", JSON.stringify(h.sleeps));

h = harness(["null"]);
await waitFor({ tabId: 7, text: "x", timeout: 1, interval: 0.001 }, h.evaluate, h.options);
check(h.sleeps[0] === 200, "interval has a floor of 0.2 s", JSON.stringify(h.sleeps.slice(0, 2)));

console.log("== until: changed ==");
h = harness(["Building", "Building", "Done"]);
r = await waitFor({ tabId: 7, text: "status()", until: "changed" }, h.evaluate, h.options);
check(r.output === "Changed after 2 s.\nBefore: Building\nNow:\nDone", "returns when the result differs from the first one, with both", JSON.stringify(r));
h = harness(["[]", "[]", "{}"]);
r = await waitFor({ tabId: 7, text: "x", until: "changed" }, h.evaluate, h.options);
check(r.output.includes("Before: []") && r.output.endsWith("Now:\n{}"), "an empty first result is a baseline like any other", JSON.stringify(r));
h = harness(["same"]);
r = await waitFor({ tabId: 7, text: "x", until: "changed", timeout: 3 }, h.evaluate, h.options);
check(r.output.startsWith("Timed out after 3 s: the result did not change. It is still: same"), "no change by the deadline", JSON.stringify(r));

console.log("== errors ==");
h = harness([{ error: "JavaScript execution error: ReferenceError: nope is not defined", errorCode: "js_execution_error" }]);
r = await waitFor({ tabId: 7, text: "nope" }, h.evaluate, h.options);
check(r.errorCode === "js_execution_error" && r.error.includes("nope is not defined") && r.error.includes("stopped on the first check, so nothing was waited for") && h.seen.length === 1, "code that throws ends the wait at once", JSON.stringify(r));
h = harness(["[]", "[]", { error: "No tab with id: 7" }]);
r = await waitFor({ tabId: 7, text: "x" }, h.evaluate, h.options);
check(r.error.includes("No tab with id: 7") && r.error.includes("stopped after 2 s (check 3)"), "a tab that goes away mid-wait", JSON.stringify(r));
const navigated = { error: "Failed to execute JavaScript: Inspected target navigated or closed", errorCode: "js_exception" };
const swapped = { error: "Security check failed: the page now in this tab is not the one that was checked", errorCode: "security_check_failed" };
h = harness(["[]", navigated, swapped, "[1]"]);
r = await waitFor({ tabId: 7, text: "x" }, h.evaluate, h.options);
check(!r.error && r.output.endsWith("[1]") && h.seen.length === 4, "a check that lost its page to a navigation is retried", JSON.stringify(r));
h = harness(["[]", navigated]);
r = await waitFor({ tabId: 7, text: "x" }, h.evaluate, h.options);
check(r.error?.includes("navigated or closed") && h.seen.length === 5, "but not for ever: four in a row end the wait", `${h.seen.length} ${JSON.stringify(r)}`);
r = await waitFor({ tabId: 7, text: "  " }, h.evaluate, h.options);
check(r.errorCode === "input_invalid" && /`text`/.test(r.error), "no code", JSON.stringify(r));
r = await waitFor({ tabId: 7, text: "x", until: "gone" }, h.evaluate, h.options);
check(r.errorCode === "input_invalid" && /until must be/.test(r.error), "an unknown until", JSON.stringify(r));

console.log("== cancellation ==");
h = harness(["[]", "[]", () => { h.controller.abort(); return { output: "[]" }; }, '["too late"]']);
r = await waitFor({ tabId: 7, text: "x" }, h.evaluate, h.options);
check(r.errorCode === "wait_cancelled" && h.seen.length === 3, "an aborted signal stops the checks", `${h.seen.length} ${JSON.stringify(r)}`);
// The real sleep has to wake on abort rather than finish its interval.
{
  const controller = new AbortController();
  const started = Date.now();
  setTimeout(() => controller.abort(), 50);
  r = await waitFor({ tabId: 7, text: "x", interval: 300 }, async () => ({ output: "[]" }), { signal: controller.signal });
  check(r.errorCode === "wait_cancelled" && Date.now() - started < 2000, "cancelling wakes a wait that is asleep between checks", `${Date.now() - started} ms ${JSON.stringify(r)}`);
}

console.log("== over the official javascript_tool ==");
const { host } = await import("../extension/runtime.js");
let script = () => ({ result: { type: "undefined" } });
const cdpCalls = [];
host.cdp = async (tabId, method, params) => { cdpCalls.push({ tabId, method, params }); return script(params); };
host.isInGroup = async (id) => tabs.get(id)?.groupId === 1;
host.groupTabIds = async () => [7];
const { runOfficialTool } = await import("../extension/tool-adapter.js");
const { javascript_tool } = await import("../extension/official/javascript-tool.js");
const { browser_batch } = await import("../extension/official/batch.js");
const { batchTools } = await import("../extension/batch-tools.js");
const waitForTool = (args, ctx) =>
  waitFor(args, (jsArgs) => javascript_tool(jsArgs, ctx), { signal: ctx?.signal, sleep: async () => {} });
const text = (reply) => reply.content.map((b) => b.text ?? `[${b.type}]`).join("");

// Runtime.evaluate with returnByValue gives arrays and objects as { type: "object", value }.
let polls = 0;
script = () => (++polls < 3
  ? { result: { type: "object", value: [] } }
  : { result: { type: "object", value: [{ id: "1042", author: "Matt", text: "are you there?" }] } });
let reply = await runOfficialTool(waitForTool, { tabId: 7, text: "newMessages()" });
check(!reply.isError && polls === 3 && text(reply).startsWith("Returned after 0 s:\n[") && text(reply).includes('"text": "are you there?"'), "an empty array keeps waiting, the first message ends it", text(reply));
check(!text(reply).includes("Tab Context"), "the reply is the result alone, no tab context", text(reply));
check(cdpCalls.every((c) => c.method === "Runtime.evaluate" && c.params.expression.includes('location.origin!=="https://chat.test"')), "every check runs under the official origin guard");
script = () => ({ result: { type: "object", value: [{ author: "Matt", token: "abc", text: "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.c2lnbmF0dXJl" }] } });
reply = await runOfficialTool(waitForTool, { tabId: 7, text: "x" });
check(text(reply).includes('"token": "[BLOCKED: Sensitive key]"') && text(reply).includes("[BLOCKED: JWT token]"), "the result is scrubbed the way javascript_tool's is", text(reply));
script = () => ({ exceptionDetails: { exception: { className: "TypeError", description: "TypeError: Cannot read properties of null" } } });
reply = await runOfficialTool(waitForTool, { tabId: 7, text: "x" });
check(reply.isError && text(reply).startsWith("JavaScript execution error: TypeError"), "an error reply is flagged as one", text(reply));

console.log("== as a browser_batch action ==");
const availableTools = batchTools({
  official: { javascript_tool },
  handlers: {},
  extra: [{ name: "wait_for", inputSchema: WAIT_FOR_SCHEMA, execute: waitForTool }],
});
polls = 0;
script = (params) => (params.expression.includes("document.title")
  ? { result: { type: "string", value: "Chat" } }
  : ++polls < 2 ? { result: { type: "boolean", value: false } } : { result: { type: "string", value: "Saved" } });
reply = await runOfficialTool(browser_batch, {
  actions: [
    { name: "wait_for", input: { tabId: "7", text: "toast()", timeout: "5" } },
    { name: "javascript_tool", input: { action: "javascript_exec", tabId: 7, text: "document.title" } },
  ],
}, { availableTools });
check(!reply.isError && /\[wait_for\] Returned after 0 s:\nSaved/.test(text(reply)) && /\[javascript_tool:javascript_exec\] Chat/.test(text(reply)), "runs in sequence with the other actions, string numbers coerced", text(reply));
reply = await runOfficialTool(browser_batch, { actions: [{ name: "wait_for", input: { tabId: 99, text: "x" } }] }, { availableTools });
check(reply.isError && /actions\[0\] \(wait_for\) failed/.test(text(reply)), "a tab outside the group is refused before anything runs", text(reply));

console.log("== the host and the extension agree on the limits ==");
const requireHost = createRequire(path.join(path.dirname(fileURLToPath(import.meta.url)), "../host/package.json"));
const hostDefs = await import(requireHost.resolve("./tool-definitions.js"));
check(JSON.stringify(hostDefs.WAIT_FOR_LIMITS) === JSON.stringify(WAIT_FOR_LIMITS), "same numbers on both sides", `${JSON.stringify(hostDefs.WAIT_FOR_LIMITS)} vs ${JSON.stringify(WAIT_FOR_LIMITS)}`);
const def = hostDefs.TOOLS.find((t) => t.name === "wait_for");
check(JSON.stringify(Object.keys(def.paramShape).sort()) === JSON.stringify(Object.keys(WAIT_FOR_SCHEMA.properties).sort()), "same parameters on both sides");

console.log(fail ? `\n${fail} FAILED` : "\nall passed");
process.exit(fail ? 1 : 0);
