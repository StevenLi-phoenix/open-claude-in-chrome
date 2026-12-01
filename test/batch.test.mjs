// browser_batch runs the official extension's code (extension/official/batch.js) over a
// stubbed chrome.* API and scripted tools, and batchTools() adapts this extension's own tools.
//
//   node test/batch.test.mjs

const tabs = new Map([
  [7, { id: 7, groupId: 1, windowId: 5, title: "App", url: "https://app.test/page" }],
  [8, { id: 8, groupId: 1, windowId: 5, title: "Other", url: "https://app.test/other" }],
  [99, { id: 99, groupId: 2, windowId: 5, title: "Outside", url: "https://elsewhere.test/" }],
]);
globalThis.chrome = {
  runtime: {},
  debugger: { onEvent: { addListener() {} }, onDetach: { addListener() {} } },
  tabs: {
    get: async (id) => { if (!tabs.has(id)) throw new Error(`No tab with id: ${id}`); return tabs.get(id); },
    query: async ({ groupId }) => [...tabs.values()].filter((t) => t.groupId === groupId),
  },
};

const { host } = await import("../extension/runtime.js");
host.isInGroup = async (id) => tabs.get(id)?.groupId === 1;
host.groupTabIds = async () => [7, 8];
const { runOfficialTool } = await import("../extension/tool-adapter.js");
const { browser_batch } = await import("../extension/official/batch.js");
const { batchTools } = await import("../extension/batch-tools.js");
const { toolSchemas } = await import("../extension/official/tool-schemas.js");

let fail = 0;
const check = (ok, label, detail = "") => {
  console.log(`${ok ? "  PASS" : "  FAIL"} ${label}${ok ? "" : `\n      ${detail}`}`);
  if (!ok) fail++;
};
const text = (r) => r.content.map((b) => b.text ?? `[${b.type}]`).join("");
const body = (t) => t.split("\n\nTab Context:")[0];

const ran = [];
const official = {
  navigate: async (args) => { ran.push(["navigate", args]); return { output: `Navigated to ${args.url}` }; },
  find: async (args) => { ran.push(["find", args]); return { error: "no match for " + args.query }; },
  read_page: async (args) => { ran.push(["read_page", args]); return { output: "tree", base64Image: "AAAA", imageFormat: "jpeg" }; },
  tabs_create_mcp: async () => { ran.push(["tabs_create_mcp"]); return { output: "created" }; },
  javascript_tool: async () => { throw new Error("page crashed"); },
};
const handlers = {
  computer: async (args) => { ran.push(["computer", args]); return { content: [{ type: "text", text: "clicked" }, { type: "image", data: "BBBB", mimeType: "image/png" }] }; },
  upload_image: async () => ({ content: [{ type: "text", text: "bad ref" }], isError: true }),
};
const availableTools = batchTools({ official, handlers });
const batch = (actions) => runOfficialTool(browser_batch, { actions }, { availableTools });

console.log("== the tool list ==");
check(["navigate", "find", "computer", "upload_image"].every((n) => availableTools.some((t) => t.name === n)), "official and own tools are listed");
check(!availableTools.some((t) => t.name === "browser_batch" || t.name === "gif_creator"), "browser_batch is not an action, and a missing handler is not listed");
check(availableTools.find((t) => t.name === "navigate").inputSchema.properties.tabId.type === "number", "schemas come from the CLI snapshot");
check(toolSchemas.computer.properties.coordinate.type === "array", "computer's coordinate is an array in the snapshot");

console.log("== a batch that works ==");
let r = await batch([
  { name: "navigate", input: { url: "https://app.test/a", tabId: "7" } },
  { name: "computer", input: { action: "left_click", coordinate: [3, 4], tabId: 7 } },
  { name: "read_page", input: { tabId: 8 } },
]);
const out = body(text(r));
check(!r.isError, "no error", out);
check(out.includes("[navigate] Navigated to https://app.test/a") && out.includes("[computer:left_click] clicked") && out.includes("[read_page] tree"), "one labelled line per action, in order", out);
check(r.content.filter((b) => b.type === "image").map((b) => b.data).join() === "BBBB,AAAA", "images are interleaved, MCP spelled", JSON.stringify(r.content.map((b) => b.type)));
check(ran.map((x) => x[0]).join() === "navigate,computer,read_page", "sequential", ran.map((x) => x[0]).join());
check(ran[0][1].tabId === 7, "a numeric tabId given as a string is coerced by the schema", JSON.stringify(ran[0][1]));
check(text(r).includes("Tab Context:") && text(r).includes("tabId 7"), "the tab list is appended");

console.log("== the first error stops it ==");
ran.length = 0;
r = await batch([
  { name: "navigate", input: { url: "https://app.test/a", tabId: 7 } },
  { name: "find", input: { query: "login", tabId: 7 } },
  { name: "navigate", input: { url: "https://app.test/b", tabId: 7 } },
]);
check(r.isError === true, "isError");
check(text(r).includes("[navigate] Navigated to https://app.test/a"), "what ran before it is reported", text(r));
check(text(r).includes("actions[1] (find) failed: no match for login (1 completed, 1 remaining)"), "which action failed, and how many ran / did not", text(r));
check(ran.length === 2, "the action after it did not run", String(ran.length));

console.log("== an own tool's error is an error ==");
r = await batch([{ name: "upload_image", input: { tabId: 7, imageId: "x" } }]);
check(r.isError === true && text(r).includes("actions[0] (upload_image) failed: bad ref"), "isError reply becomes error", text(r));

console.log("== checks before anything runs ==");
ran.length = 0;
r = await batch([
  { name: "navigate", input: { url: "https://app.test/a", tabId: 7 } },
  { name: "navigate", input: { url: "https://x.test/", tabId: 99 } },
]);
check(r.isError === true && text(r).includes("actions[1] (navigate) failed:") && ran.length === 0, "a tab outside the group stops the batch before the first action", text(r) + " ran=" + ran.length);
r = await batch([]);
check(r.isError && text(r).includes("actions must be a non-empty array"), "empty");
r = await batch([{ name: "browser_batch", input: { actions: [] } }]);
check(r.isError && text(r).includes("cannot be nested"), "no nesting", text(r));
r = await batch([{ name: "navigate" }]);
check(r.isError && text(r).includes("actions[0].input must be an object"), "input must be an object", text(r));
r = await batch([{ name: "no_such_tool", input: {} }]);
check(r.isError && text(r).includes('unknown tool "no_such_tool"'), "an unknown tool", text(r));
r = await runOfficialTool(browser_batch, { actions: [{ name: "navigate", input: {} }] });
check(r.isError && text(r).includes("availableTools not provided"), "no tool list, no batch", text(r));

console.log("== tabs_create_mcp is exempt from the tab check ==");
r = await batch([{ name: "tabs_create_mcp", input: { tabId: 99 } }]);
check(!r.isError && text(r).includes("[tabs_create_mcp] created"), "tabId is not validated for the tab tools", text(r));

console.log("== a tool that throws ==");
availableTools.push({ name: "javascript_tool", inputSchema: toolSchemas.javascript_tool, execute: official.javascript_tool });
r = await batch([
  { name: "navigate", input: { url: "https://app.test/a", tabId: 7 } },
  { name: "javascript_tool", input: { action: "javascript_exec", text: "1", tabId: 7 } },
]);
check(r.isError && text(r).includes("Failed to execute batch: page crashed (1 completed)"), "reported with how many completed", text(r));

console.log(fail ? `\n${fail} failed` : "\nall passed");
process.exit(fail ? 1 : 0);
