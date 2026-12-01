// read_page / get_page_text / form_input / find run the official extension's code
// (extension/official/page-tools.js, find.js). The page-side halves need a browser, so this
// stubs chrome.scripting.executeScript with canned page answers and checks what the tool does
// with them; the live behaviour is covered by the end-to-end run (docs/parity.md).
//
//   node test/page.test.mjs

const tabs = new Map([[7, { id: 7, groupId: 1, title: "Shop", url: "https://shop.test/p?id=1&token=abc123def456" }]]);
let nextScript = null, lastScript = null;
globalThis.chrome = {
  runtime: { getURL: () => "chrome-extension://x/" },
  debugger: { onEvent: { addListener() {} } },
  tabs: { get: async (id) => { if (!tabs.has(id)) throw new Error(`No tab with id: ${id}`); return tabs.get(id); } },
  scripting: { executeScript: async (details) => { lastScript = details; return [{ result: nextScript }]; } },
};
const { host } = await import("../extension/runtime.js");
host.isInGroup = async (id) => tabs.get(id)?.groupId === 1;
host.groupTabIds = async () => [7];
const { runOfficialTool } = await import("../extension/tool-adapter.js");
const { read_page, get_page_text, form_input } = await import("../extension/official/page-tools.js");
const { find } = await import("../extension/official/find.js");

let fail = 0;
const check = (ok, label, detail = "") => { console.log(`${ok ? "  PASS" : "  FAIL"} ${label}${ok ? "" : `\n      ${detail}`}`); if (!ok) fail++; };
const text = (r) => r.content.map((b) => b.text ?? `[${b.type}]`).join("");

console.log("== read_page ==");
nextScript = { pageContent: 'textbox "Email" [ref_1]\nbutton "Buy" [ref_2]', viewport: { width: 1280, height: 720 } };
let r = await runOfficialTool(read_page, { tabId: 7, filter: "interactive", depth: 3, ref_id: "ref_9", max_chars: 1000 });
check(!r.isError && text(r).startsWith('textbox "Email" [ref_1]\nbutton "Buy" [ref_2]\n\nViewport: 1280x720\n\nTab Context:'), "tree, viewport, tab context", text(r));
check(JSON.stringify(lastScript.args) === JSON.stringify(["interactive", 3, 1000, "ref_9", false]), "arguments reach the page script", JSON.stringify(lastScript.args));
nextScript = { error: "Element with ref_id 'ref_9' not found." };
r = await runOfficialTool(read_page, { tabId: 7 });
check(r.isError && text(r).startsWith("Element with ref_id"), "a stale ref is an error", text(r));
nextScript = undefined;
r = await runOfficialTool(read_page, { tabId: 7 });
check(r.isError && text(r).includes("Page script returned empty result"), "no answer from the page", text(r));
r = await runOfficialTool(read_page, { tabId: 99 });
check(r.isError, "unknown tab", text(r));

console.log("== get_page_text ==");
nextScript = { text: "Hello world", source: "article", fellBack: false, title: "Shop", url: "https://shop.test/p?token=abc123def456" };
r = await runOfficialTool(get_page_text, { tabId: 7 });
check(text(r).startsWith("Title: Shop\nURL: https://shop.test/p?token=REDACTED\nSource element: <article>\n---\nHello world"), "header and body, URL redacted", text(r));
check(lastScript.args[0] === 50000, "default max_chars is 50000", String(lastScript.args));
nextScript = { text: "", source: "none", title: "x", url: "https://shop.test/", error: "No text content found. Page may contain only images, videos, or canvas-based content." };
r = await runOfficialTool(get_page_text, { tabId: 7, max_chars: 10 });
check(r.isError && text(r).startsWith("No text content found."), "no text is an error", text(r));

console.log("== form_input ==");
nextScript = { output: 'Set text value to "a@b.test" (previous: "")' };
r = await runOfficialTool(form_input, { tabId: 7, ref: "ref_1", value: "a@b.test" });
check(!r.isError && text(r).startsWith('Set text value to "a@b.test" (previous: "")'), "page answer is returned", text(r));
nextScript = { error: 'No element found with reference: "ref_1".', errorCode: "ref_stale" };
r = await runOfficialTool(form_input, { tabId: 7, ref: "ref_1", value: "x" });
check(r.isError && text(r).startsWith("No element found with reference"), "stale ref", text(r));
nextScript = { weird: true };
r = await runOfficialTool(form_input, { tabId: 7, ref: "ref_1", value: "x" });
check(r.isError && text(r).startsWith("The page gave no usable answer"), "an unusable answer", text(r));
r = await runOfficialTool(form_input, { tabId: 7, value: "x" });
check(r.isError && /ref parameter is required/.test(text(r)), "ref is required", text(r));
r = await runOfficialTool(form_input, { tabId: 7, ref: "ref_1" });
check(r.isError && /Value parameter is required/.test(text(r)), "value is required", text(r));

console.log("== find (local matcher) ==");
const node = (ref, role, name, extra = {}) => ({ ref, role, name, meta: { visible: true, inViewport: true, texts: { text: name }, ...extra } });
nextScript = { findNodes: [node("ref_1", "textbox", "Search"), node("ref_2", "button", "Add to cart"), node("ref_3", "link", "Contact us")], findTruncated: false, findMetaPartial: false, fileInputRefs: [] };
r = await runOfficialTool(find, { tabId: 7, query: "add to cart button" });
check(!r.isError && text(r).startsWith("1 element shares words with the query") && text(r).indexOf("ref_2") < text(r).indexOf("ref_1"), "the element that shares words with the query comes first", text(r));
nextScript = { findNodes: [node("ref_1", "link", "Contact us")], findTruncated: false, findMetaPartial: false };
r = await runOfficialTool(find, { tabId: 7, query: "zzzz qqqq" });
check(r.isError || /ref_1/.test(text(r)), "an unmatched query answers without crashing", text(r));
r = await runOfficialTool(find, { tabId: 7, query: "   " });
check(r.isError && /Query parameter is required/.test(text(r)), "empty query", text(r));
nextScript = { nothing: 1 };
r = await runOfficialTool(find, { tabId: 7, query: "x" });
check(r.isError && /Could not read this page's elements/.test(text(r)), "no node list from the page", text(r));

console.log(fail ? `\n${fail} FAILED` : "\nall passed");
process.exit(fail ? 1 : 0);
