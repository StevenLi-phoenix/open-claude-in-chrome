// tabs_context_mcp / tabs_create_mcp / tabs_close_mcp run the official extension's code
// (extension/official/tabs.js) over a stubbed chrome.* API.
//
//   node test/tabs.test.mjs

const tabs = new Map([
  [7, { id: 7, index: 0, groupId: 1, windowId: 5, title: "App", url: "https://app.test/?access_token=abc123def456" }],
  [8, { id: 8, index: 0, groupId: -1, windowId: 6, title: "Elsewhere", url: "https://other.test/" }],
]);
let nextId = 20, groupExists = true;
globalThis.chrome = {
  runtime: { getURL: () => "chrome-extension://x/" },
  debugger: { onEvent: { addListener() {} }, sendCommand: async () => ({}) },
  tabGroups: { TAB_GROUP_ID_NONE: -1, get: async (id) => { if (!groupExists || id !== 1) throw new Error("No group"); return { id, windowId: 5 }; } },
  tabs: {
    get: async (id) => { if (!tabs.has(id)) throw new Error(`No tab with id: ${id}`); return tabs.get(id); },
    query: async (q = {}) => [...tabs.values()].filter((t) => (q.groupId === undefined || t.groupId === q.groupId) && (q.windowType === undefined || true)),
    create: async ({ windowId, url }) => { const t = { id: nextId++, index: 9, groupId: -1, windowId, title: "", url: "", pendingUrl: url }; tabs.set(t.id, t); return t; },
    group: async ({ tabIds, groupId }) => { tabs.get(tabIds).groupId = groupId; return groupId; },
    remove: async (id) => { tabs.delete(id); },
  },
};

const { host } = await import("../extension/runtime.js");
host.cdp = async () => ({});
host.isInGroup = async (id) => tabs.get(id)?.groupId === 1;
host.groupTabIds = async () => [...tabs.values()].filter((t) => t.groupId === 1).map((t) => t.id);
host.getTabGroupId = () => (groupExists ? 1 : null);
host.ensureTabGroup = async (create) => { if (!groupExists && create) { groupExists = true; tabs.set(30, { id: 30, index: 0, groupId: 1, windowId: 5, title: "New Tab", url: "chrome://newtab/" }); nextId = 31; } };
const { runOfficialTool } = await import("../extension/tool-adapter.js");
const { tabs_context_mcp, tabs_create_mcp, tabs_close_mcp } = await import("../extension/official/tabs.js");

let fail = 0;
const check = (ok, label, detail = "") => {
  console.log(`${ok ? "  PASS" : "  FAIL"} ${label}${ok ? "" : `\n      ${detail}`}`);
  if (!ok) fail++;
};
const text = (r) => r.content.map((b) => b.text ?? `[${b.type}]`).join("");

let r = await runOfficialTool(tabs_context_mcp, {});
let t = text(r);
check(!r.isError && t.startsWith('{"availableTabs":[{"tabId":7,"title":"App","url":"https://app.test/?access_token=REDACTED"}],"selectedTabId":7,"tabGroupId":1}'), "context lists the group as JSON, URL redacted", t.slice(0, 200));
check(t.includes("\n\nTab Context:\n- Available tabs:\n  • tabId 7: "), "context ends with the Tab Context footer", t);

r = await runOfficialTool(tabs_create_mcp, {});
t = text(r);
check(t.startsWith("Created new tab. Tab ID: 20") && t.includes("tabId 20:"), "create reports the new tab id", t);
check(tabs.get(20).groupId === 1, "the new tab joined the group");

r = await runOfficialTool(tabs_close_mcp, { tabId: 20 });
t = text(r);
check(t.startsWith("Closed tab 20. 1 tab(s) remain."), "close reports what remains", t);
r = await runOfficialTool(tabs_close_mcp, { tabId: 8 });
check(r.isError && text(r).startsWith("Tab 8 is not in this session's tab group."), "a tab outside the group is not closed", text(r));
check(tabs.has(8), "the outside tab is still open");
r = await runOfficialTool(tabs_close_mcp, { tabId: 99 });
check(r.isError && text(r).startsWith("Tab 99 does not exist"), "an unknown tab", text(r));
r = await runOfficialTool(tabs_close_mcp, {});
check(r.isError && text(r) === "Missing required parameter tabId (integer)", "missing tabId", text(r));
r = await runOfficialTool(tabs_close_mcp, { tabId: "7" });
check(r.isError && text(r) === "tabId must be an integer, received a string", "tabId of the wrong type", text(r));

groupExists = false;
r = await runOfficialTool(tabs_context_mcp, {});
check(/^No MCP tab groups found\./.test(text(r)), "no group, no createIfEmpty", text(r));
r = await runOfficialTool(tabs_create_mcp, {});
check(r.isError && /^No MCP tab group exists\./.test(text(r)), "create without a group is an error", text(r));
r = await runOfficialTool(tabs_context_mcp, { createIfEmpty: true });
check(!r.isError && text(r).includes('"tabId":30'), "createIfEmpty makes a group", text(r));

console.log(fail ? `\n${fail} FAILED` : "\nall passed");
process.exit(fail ? 1 : 0);
