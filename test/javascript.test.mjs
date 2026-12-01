// javascript_tool runs the official extension's code (extension/official/javascript-tool.js) over
// a stubbed chrome.* API and a scripted Runtime.evaluate.
//
//   node test/javascript.test.mjs

const tabs = new Map([
  [7, { id: 7, groupId: 1, windowId: 5, title: "App", url: "https://app.test/page?x=1" }],
  [9, { id: 9, groupId: 1, windowId: 5, title: "Settings", url: "chrome://settings/" }],
]);
globalThis.chrome = {
  runtime: {},
  debugger: { onEvent: { addListener() {} }, onDetach: { addListener() {} } },
  tabs: {
    get: async (id) => { if (!tabs.has(id)) throw new Error(`No tab with id: ${id}`); return tabs.get(id); },
    query: async ({ groupId }) => [...tabs.values()].filter((t) => t.groupId === groupId),
  },
};

const calls = [];
let script = () => ({ result: { type: "undefined" } });
const { host } = await import("../extension/runtime.js");
host.cdp = async (tabId, method, params, timeoutMs) => { calls.push({ tabId, method, params, timeoutMs }); return script(params); };
host.isInGroup = async (id) => tabs.get(id)?.groupId === 1;
host.groupTabIds = async () => [7, 9];
const { runOfficialTool } = await import("../extension/tool-adapter.js");
const { javascript_tool } = await import("../extension/official/javascript-tool.js");

let fail = 0;
const check = (ok, label, detail = "") => {
  console.log(`${ok ? "  PASS" : "  FAIL"} ${label}${ok ? "" : `\n      ${detail}`}`);
  if (!ok) fail++;
};
const text = (r) => r.content.map((b) => b.text ?? `[${b.type}]`).join("");
const run = (code, extra = {}) => runOfficialTool(javascript_tool, { action: "javascript_exec", tabId: 7, text: code, ...extra });
const body = (t) => t.split("\n\nTab Context:")[0];

console.log("== the evaluate ==");
script = () => ({ result: { type: "number", value: 42 } });
let r = await run("40 + 2");
check(!r.isError && body(text(r)) === "42", "a value comes back as text", text(r));
const p = calls.at(-1);
check(p.method === "Runtime.evaluate" && p.params.replMode === true && p.params.awaitPromise === true && p.params.returnByValue === true, "REPL semantics, awaited, by value", JSON.stringify(p.params));
check(p.params.timeout === 40000 && p.timeoutMs === 45000, "evaluate limited to 40 s, the command to 45 s", `${p.params.timeout} / ${p.timeoutMs}`);
check(p.params.expression.includes('if(location.origin!=="https://app.test")throw"_') && p.params.expression.includes("{40 + 2\n}"), "the code only runs on the page that was checked", p.params.expression);

console.log("== results ==");
script = () => ({ result: { type: "undefined" } });
check(body(text(await run("void 0"))) === "undefined", "undefined");
script = () => ({ result: { type: "object", subtype: "null", value: null } });
check(body(text(await run("null"))) === "null", "null");
script = () => ({ result: { type: "string", value: "hello" } });
check(body(text(await run("'hello'"))) === "hello", "a string is returned as it is");
script = () => ({ result: { type: "object", value: { user: "a", password: "hunter2", nested: { api_key: "k", ok: 1 }, cookies: "x" } } });
let t = body(text(await run("obj")));
check(!t.includes("hunter2") && t.includes('"password": "[BLOCKED: Sensitive key]"') && t.includes('"api_key": "[BLOCKED: Sensitive key]"') && t.includes('"cookies": "[BLOCKED: Cookie access]"') && t.includes('"ok": 1'), "sensitive keys and cookies are blocked inside objects", t);
script = () => ({ result: { type: "string", value: "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.c2lnbmF0dXJl" } });
check(body(text(await run("jwt"))) === "[BLOCKED: JWT token]", "a JWT is blocked");
script = () => ({ result: { type: "string", value: "a=1&b=2" } });
check(body(text(await run("qs"))) === "[BLOCKED: Cookie/query string data]", "a query string is blocked");
script = () => ({ result: { type: "string", value: "x ".repeat(800) } });
t = body(text(await run("long")));
check(t.endsWith("[TRUNCATED]") && t.length < 1100, "a long string value is cut at 1000 characters", String(t.length));
script = () => ({ result: { type: "object", subtype: "array", description: "Array(3)", value: [1, 2, 3] } });
check(body(text(await run("[1,2,3]"))) === "Array(3)", "an array is described", text(await run("[1,2,3]")));

console.log("== errors ==");
script = () => ({ exceptionDetails: { exception: { className: "ReferenceError", description: "ReferenceError: nope is not defined\n    at <anonymous>:1:1" } } });
r = await run("nope");
check(r.isError && text(r).startsWith("JavaScript execution error: ReferenceError: nope is not defined"), "a thrown error is reported", text(r));
script = () => ({ exceptionDetails: { exception: { description: "Error: Script execution was terminated" } } });
r = await run("while(1);");
check(r.isError && text(r).startsWith("JavaScript execution error: Execution timeout: Code exceeded 40-second limit"), "a runaway script times out", text(r));
// "Illegal return statement" retries inside an async function.
let n = 0;
script = (params) => (++n === 1
  ? { exceptionDetails: { scriptId: "1", exception: { className: "SyntaxError", description: "SyntaxError: Illegal return statement" } } }
  : { result: { type: "number", value: 5 } });
r = await run("return 5");
check(body(text(r)) === "5" && calls.at(-1).params.expression.includes("(async()=>{\nreturn 5\n})()") && calls.at(-1).params.replMode === false, "`return` at top level is retried inside an async function", text(r));
// The page changed under the evaluate: the guard throws its own id.
script = (params) => ({ exceptionDetails: { exception: { value: /throw"(_[0-9a-f]+)"/.exec(params.expression)[1] } } });
r = await run("1");
check(r.isError && text(r).startsWith("Security check failed: the page now in this tab is not the one that was checked"), "a navigation during the evaluate is refused", text(r));
script = () => { throw new Error("Inspected target navigated or closed"); };
r = await run("1");
check(r.isError && /Failed to execute JavaScript: Inspected target navigated or closed The tab navigated or was closed mid-evaluation/.test(text(r)), "a tab that went away mid-evaluate", text(r));

console.log("== guards ==");
calls.length = 0;
r = await run("1", { tabId: 9 });
check(r.isError && text(r).startsWith("JavaScript execution is not allowed on chrome:// pages."), "chrome:// pages", text(r));
r = await run("1", { action: "run" });
check(r.isError && /'javascript_exec' is the only supported action/.test(text(r)), "wrong action", text(r));
r = await run("");
check(r.isError && /Code parameter is required/.test(text(r)), "no code", text(r));
check(calls.length === 0, "none of those reached the page");

console.log(fail ? `\n${fail} FAILED` : "\nall passed");
process.exit(fail ? 1 : 0);
