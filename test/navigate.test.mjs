// navigate and resize_window run the official extension's code (extension/official/navigate.js)
// over a stubbed chrome.* API, including the "Leave site?" dialog policy it arms around a
// navigation.
//
//   node test/navigate.test.mjs

let onEvent, detached;
const tabs = new Map([
  [7, { id: 7, groupId: 1, windowId: 5, title: "App", url: "https://app.test/form" }],
  [8, { id: 8, groupId: -1, windowId: 6, title: "Elsewhere", url: "https://other.test/" }],
]);
const sent = [], updates = [], windowUpdates = [];
let dialogOnNavigate = false, attached = true, pending = null;
const nav = {};
for (const name of ["onBeforeNavigate", "onCommitted", "onErrorOccurred", "onReferenceFragmentUpdated", "onHistoryStateUpdated"]) {
  const fns = new Set();
  nav[name] = { addListener: (f) => fns.add(f), removeListener: (f) => fns.delete(f), fire: (d) => fns.forEach((f) => f(d)) };
}
// The browser starting a main-frame navigation and committing it.
const commit = (id, url, transitionQualifiers = []) => {
  nav.onBeforeNavigate.fire({ tabId: id, frameId: 0, url });
  tabs.get(id).url = url;
  nav.onCommitted.fire({ tabId: id, frameId: 0, url, transitionType: "typed", transitionQualifiers });
};
globalThis.chrome = {
  runtime: { lastError: undefined },
  webNavigation: nav,
  debugger: {
    onEvent: { addListener: (fn) => { onEvent = fn; }, removeListener() {} },
    onDetach: { addListener: (fn) => { detached = fn; } },
    getTargets: (cb) => cb([{ tabId: 7, attached }]),
    sendCommand: (target, method, params, cb) => {
      sent.push([target.tabId, method, params]);
      // Accepting the dialog lets the page go; dismissing it keeps the page where it is.
      if (method === "Page.handleJavaScriptDialog" && params.accept && pending) setTimeout(() => commit(pending.id, pending.url), 5);
      cb?.();
    },
  },
  tabs: {
    get: async (id) => { if (!tabs.has(id)) throw new Error(`No tab with id: ${id}`); return tabs.get(id); },
    query: async ({ groupId }) => [...tabs.values()].filter((t) => t.groupId === groupId),
    update: async (id, { url }) => {
      updates.push([id, url]);
      if (dialogOnNavigate) {
        pending = { id, url };
        setTimeout(() => onEvent({ tabId: id }, "Page.javascriptDialogOpening", { type: "beforeunload", url: tabs.get(id).url }), 10);
      } else setTimeout(() => commit(id, url), 5);
    },
    goBack: async (id) => { updates.push([id, "back"]); setTimeout(() => commit(id, "https://app.test/previous", ["forward_back"]), 5); },
    goForward: async (id) => { updates.push([id, "forward"]); setTimeout(() => commit(id, "https://app.test/next", ["forward_back"]), 5); },
  },
  windows: { update: async (id, info) => { windowUpdates.push([id, info]); } },
};

const { host } = await import("../extension/runtime.js");
host.cdp = async (tabId, method, params) => { sent.push([tabId, method, params]); return {}; };
host.ensureAttached = async () => {};
host.isInGroup = async (id) => tabs.get(id)?.groupId === 1;
host.groupTabIds = async () => [7];
const { cdpCapture } = await import("../extension/cdp-capture.js");
const { runOfficialTool } = await import("../extension/tool-adapter.js");
const { navigate, resize_window } = await import("../extension/official/navigate.js");

let fail = 0;
const check = (ok, label, detail = "") => {
  console.log(`${ok ? "  PASS" : "  FAIL"} ${label}${ok ? "" : `\n      ${detail}`}`);
  if (!ok) fail++;
};
const text = (r) => r.content.map((b) => b.text ?? `[${b.type}]`).join("");

console.log("== navigate ==");
let r = await runOfficialTool(navigate, { tabId: 7, url: "example.test/a?token=abcdef123456" });
let t = text(r);
check(!r.isError && t.startsWith("Navigated to https://example.test/a?token=REDACTED"), "navigates, URL in the reply redacted", t);
check(updates.at(-1)[1] === "https://example.test/a?token=abcdef123456", "the real URL is what the tab is sent to (https:// added)", JSON.stringify(updates));
check(sent.some(([id, m]) => id === 7 && m === "Page.enable"), "Page is enabled first, so a Leave-site dialog is reported");
check(t.includes("\n\nTab Context:\n"), "reply ends with the Tab Context footer", t);

attached = false;
sent.length = 0;
r = await runOfficialTool(navigate, { tabId: 7, url: "https://example.test/b" });
check(!r.isError && sent.some(([, m]) => m === "Page.enable"), "an unattached tab is attached, then Page is enabled", JSON.stringify(sent));
attached = true;

r = await runOfficialTool(navigate, { tabId: 7, url: "back" });
t = text(r);
check(t.startsWith("Navigated back to https://app.test/previous"), "back", t);
r = await runOfficialTool(navigate, { tabId: 7, url: "forward" });
check(/^Navigated forward/.test(text(r)), "forward", text(r));

console.log("== Leave site? ==");
dialogOnNavigate = true;
sent.length = 0;
r = await runOfficialTool(navigate, { tabId: 7, url: "https://example.test/c" });
t = text(r);
check(r.isError && t.startsWith('Navigation was blocked by a "Leave site?" dialog'), "an unsaved-changes dialog blocks the navigation", t);
check(sent.some(([id, m, p]) => id === 7 && m === "Page.handleJavaScriptDialog" && p.accept === false), "the dialog is dismissed", JSON.stringify(sent));
check(t.includes("retry with force: true"), "the reply says how to override", t);

sent.length = 0;
r = await runOfficialTool(navigate, { tabId: 7, url: "https://example.test/d", force: true });
t = text(r);
check(!r.isError && t.includes('(discarded a "Leave site?" dialog'), "force: true accepts the dialog and says so", t);
check(sent.some(([, m, p]) => m === "Page.handleJavaScriptDialog" && p.accept === true), "the dialog is accepted", JSON.stringify(sent));
dialogOnNavigate = false;

console.log("== errors ==");
r = await runOfficialTool(navigate, { tabId: 8, url: "https://example.test/" });
check(r.isError && /^Failed to navigate: /.test(text(r)), "a tab outside the group", text(r));
r = await runOfficialTool(navigate, { tabId: 7, url: "" });
check(r.isError && /URL parameter is required/.test(text(r)), "missing url", text(r));
r = await runOfficialTool(navigate, { tabId: 7, url: "https://" });
check(r.isError && /Invalid URL: https:\/\//.test(text(r)), "an unparseable URL", text(r));

console.log("== resize_window ==");
r = await runOfficialTool(resize_window, { tabId: 7, width: 1024.7, height: 768 });
check(text(r).startsWith("Successfully resized window containing tab 7 to 1024x768 pixels"), "resizes", text(r));
check(JSON.stringify(windowUpdates.at(-1)) === '[5,{"width":1024,"height":768}]', "the window is updated with whole pixels only", JSON.stringify(windowUpdates));
r = await runOfficialTool(resize_window, { tabId: 7, width: 9000, height: 100 });
check(r.isError && /Dimensions exceed 8K resolution limit/.test(text(r)), "over 8K", text(r));
r = await runOfficialTool(resize_window, { tabId: 7, width: -1, height: 100 });
check(r.isError, "negative size", text(r));
r = await runOfficialTool(resize_window, { tabId: 7, width: 100 });
check(r.isError && /Both width and height parameters are required/.test(text(r)), "missing height", text(r));

// A navigation parked on a dialog is released when the debugger detaches from the tab.
let released = false;
const parked = cdpCapture.waitForBeforeunloadResolution(7, 60000, new Promise(() => {})).then(() => { released = true; });
detached({ tabId: 7 }, "target_closed");
await parked;
check(released, "a debugger detach releases a navigation waiting on a dialog");
console.log(fail ? `\n${fail} FAILED` : "\nall passed");
process.exit(fail ? 1 : 0);
