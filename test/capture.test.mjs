// The console / network tools run the official extension's code (extension/official/*) over a
// stubbed chrome.* API. These checks feed it CDP events and read the replies back, so a refresh
// from a newer official build that changes the wording or the buffering shows up here.
//
//   node test/capture.test.mjs

let listener;
const tabs = new Map([
  [7, { id: 7, groupId: 1, title: "App", url: "https://app.test/page?id=1&access_token=abc123def456" }],
  [8, { id: 8, groupId: 2, title: "Other", url: "https://other.test/" }],
]);
const sent = [];
globalThis.chrome = {
  debugger: { onEvent: { addListener: (fn) => { listener = fn; } }, onDetach: { addListener() {} }, sendCommand: async () => ({}) },
  tabs: {
    get: async (id) => { if (!tabs.has(id)) throw new Error("No tab"); return tabs.get(id); },
    query: async ({ groupId }) => [...tabs.values()].filter((t) => t.groupId === groupId),
  },
};

const { host } = await import("../extension/runtime.js");
host.cdp = async (tabId, method, params) => { sent.push([tabId, method, params]); return {}; };
host.isInGroup = async (id) => tabs.get(id)?.groupId === 1;
host.groupTabIds = async () => [7];
const { runOfficialTool } = await import("../extension/tool-adapter.js");
const { read_console_messages, read_network_requests } = await import("../extension/official/console-network.js");

let fail = 0;
const check = (ok, label, detail = "") => {
  console.log(`${ok ? "  PASS" : "  FAIL"} ${label}${ok ? "" : `\n      ${detail}`}`);
  if (!ok) fail++;
};
const text = (r) => r.content.map((b) => b.text ?? `[${b.type}]`).join("");
const fire = (method, params, tabId = 7) => listener({ tabId }, method, params);

console.log("== console ==");
let r = await runOfficialTool(read_console_messages, { tabId: 7 });
check(/^No console messages found for this tab\./.test(text(r)) && !r.isError, "empty buffer note", text(r));
check(sent.some(([, m]) => m === "Runtime.enable"), "the first call enables Runtime");

const frame = { url: "https://app.test/app.js?token=abcdef0123456789ABCDEF", lineNumber: 3, columnNumber: 9 };
fire("Runtime.consoleAPICalled", { type: "log", args: [{ value: "hello" }, { description: "https://api.test/me?token=abc123def" }], timestamp: 1000, stackTrace: { callFrames: [frame] } });
fire("Runtime.consoleAPICalled", { type: "error", args: [{ value: "boom" }], timestamp: 2000, stackTrace: { callFrames: [frame] } });
fire("Runtime.exceptionThrown", { exceptionDetails: { text: "Uncaught", exception: { description: "TypeError: x is not a function" }, url: "https://app.test/app.js", lineNumber: 1, columnNumber: 2, stackTrace: { callFrames: [{ functionName: "run", url: "https://app.test/app.js", lineNumber: 1, columnNumber: 2 }] } } });
r = await runOfficialTool(read_console_messages, { tabId: 7 });
let t = text(r);
check(t.startsWith("Found 3 console messages:\n\n[1] ["), "header and first entry", t.slice(0, 80));
check(t.includes("[LOG] (https://app.test/app.js?token=REDACTED:3:9)\nhello https://api.test/me?token=REDACTED"), "message text and frame url are redacted", t);
check(t.includes("[EXCEPTION]") && t.includes("Stack trace:\n    at run (https://app.test/app.js:1:2)"), "exception with stack trace", t);
check(t.includes("Tab Context:") && t.includes("tabId 7:") && !t.includes("access_token=abc123"), "tab context, URL redacted", t);

r = await runOfficialTool(read_console_messages, { tabId: 7, onlyErrors: true });
check(text(r).startsWith("Found 2 error/exception messages:"), "onlyErrors", text(r).slice(0, 60));
r = await runOfficialTool(read_console_messages, { tabId: 7, pattern: "BOOM", limit: 1 });
check(text(r).startsWith("Found 1 console messages:"), "pattern is a case-insensitive regex", text(r).slice(0, 60));
r = await runOfficialTool(read_console_messages, { tabId: 7, limit: 2, clear: true });
check(text(r).startsWith("Found 3 console messages (showing first 2 of 3):"), "limit", text(r).slice(0, 80));
r = await runOfficialTool(read_console_messages, { tabId: 7, onlyErrors: true });
check(text(r).startsWith("No console errors or exceptions found for this tab."), "clear empties the buffer", text(r).slice(0, 60));

fire("Runtime.consoleAPICalled", { type: "log", args: [{ value: "same site" }], timestamp: 3000, stackTrace: { callFrames: [{ url: "https://app.test/a.js", lineNumber: 0, columnNumber: 0 }] } });
fire("Runtime.consoleAPICalled", { type: "log", args: [{ value: "other site" }], timestamp: 4000, stackTrace: { callFrames: [{ url: "https://elsewhere.test/a.js", lineNumber: 0, columnNumber: 0 }] } });
r = await runOfficialTool(read_console_messages, { tabId: 7 });
check(text(r).startsWith("Found 1 console messages:") && text(r).includes("other site"), "messages from a different domain replace the old ones", text(r).slice(0, 100));

r = await runOfficialTool(read_console_messages, { tabId: 8 });
check(r.isError && /^Failed to read console messages: Tab 8 is not in the same group/.test(text(r)), "a tab outside the group is refused", text(r));
r = await runOfficialTool(read_console_messages, { tabId: 99 });
check(r.isError, "an unknown tab is an error", text(r));

console.log("== network ==");
r = await runOfficialTool(read_network_requests, { tabId: 7 });
check(/^No network requests found for this tab\./.test(text(r)), "empty buffer note", text(r));
check(sent.some(([, m, p]) => m === "Network.enable" && p?.maxPostDataSize === 65536), "Network.enable with maxPostDataSize");

const req = (requestId, url, method = "GET", extra = {}) => fire("Network.requestWillBeSent", { requestId, request: { url, method }, documentURL: "https://app.test/page", ...extra });
req("1", "https://app.test/api/items?token=abc123def456");
req("2", "https://app.test/api/save", "POST");
req("3", "https://cdn.test/x.png");
req("4", "https://app.test/slow");
fire("Network.responseReceived", { requestId: "1", response: { status: 200 } });
fire("Network.responseReceived", { requestId: "2", response: { status: 500 } });
fire("Network.loadingFailed", { requestId: "3", errorText: "net::ERR_BLOCKED_BY_CLIENT", canceled: false });
r = await runOfficialTool(read_network_requests, { tabId: 7 });
t = text(r);
check(t.startsWith("Found 4 network requests:\n\n1. url: https://app.test/api/items?token=REDACTED\n   method: GET\n   statusCode: 200"), "listing", t.slice(0, 160));
check(t.includes("3. url: https://cdn.test/x.png\n   method: GET\n   statusCode: none\n   failed: net::ERR_BLOCKED_BY_CLIENT"), "failed request", t);
check(t.includes("4. url: https://app.test/slow\n   method: GET\n   statusCode: pending"), "pending request", t);
r = await runOfficialTool(read_network_requests, { tabId: 7, urlPattern: "/api/" });
check(text(r).startsWith('Found 2 network requests (filtered by URL pattern: "/api/"):'), "urlPattern", text(r).slice(0, 90));
r = await runOfficialTool(read_network_requests, { tabId: 7, urlPattern: "/api/", limit: 1, clear: true });
check(text(r).includes("(showing first 1 of 2):"), "limit", text(r).slice(0, 120));
r = await runOfficialTool(read_network_requests, { tabId: 7 });
check(text(r).startsWith("No network requests found for this tab."), "clear empties the buffer", text(r).slice(0, 60));
req("5", "https://app.test/a", "GET", { documentURL: "https://app.test/page" });
req("6", "https://elsewhere.test/b", "GET", { documentURL: "https://elsewhere.test/" });
r = await runOfficialTool(read_network_requests, { tabId: 7 });
check(text(r).startsWith("Found 1 network request:") && text(r).includes("elsewhere.test/b"), "a different document domain clears the list", text(r).slice(0, 100));

console.log("== security check ==");
// the tool reads the tab's URL, then checks it again before answering; the second read says it moved
let flips = 0;
const realGet = chrome.tabs.get;
chrome.tabs.get = async (id) => { const tab = await realGet(id); return flips++ === 1 ? { ...tab, url: "https://evil.test/" } : tab; };
r = await runOfficialTool(read_console_messages, { tabId: 7 });
chrome.tabs.get = realGet;
check(r.isError && text(r).includes("navigated to a different domain during read console messages"), "a tab that changed site mid-call is refused", text(r));

console.log(fail ? `\n${fail} FAILED` : "\nall passed");
process.exit(fail ? 1 : 0);
