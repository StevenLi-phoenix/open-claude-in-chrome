// Runs an official tool body (./official/*) and turns its result into the MCP reply this
// extension sends back. Repo glue.
//
// An official tool is `async (args, ctx) => result` where ctx.tabId is the tab the session
// is working in and result is `{ output | error, tabContext?, base64Image? }`. The official
// extension formats it with resultContent (./official/results.js); the only change here is
// the image block, which the API spells { source: { media_type, data } } and MCP spells
// { data, mimeType }.

import { resultContent } from "./official/results.js";
import { host } from "./runtime.js";

function toMcpBlock(block) {
  if (block.type === "image" && block.source)
    return { type: "image", data: block.source.data, mimeType: block.source.media_type };
  return block;
}

export async function runOfficialTool(execute, args, extraCtx) {
  // The tab the "same group" check is made against: any tab already in the group.
  const ids = (await host.groupTabIds?.().catch(() => [])) ?? [];
  const ctx = { tabId: ids.length > 0 ? ids[0] : args?.tabId, ...extraCtx };
  let result;
  try {
    result = await execute(args ?? {}, ctx);
  } catch (error) {
    // What the official executor does with a tool that throws (Xo: Jo(error.message)).
    result = { error: error instanceof Error ? error.message : String(error) };
  }
  const content = resultContent(result, { includeTabContext: true });
  const blocks = typeof content === "string" ? [{ type: "text", text: content }] : content.map(toMcpBlock);
  return { content: blocks, ...(result.error ? { isError: true } : {}) };
}
