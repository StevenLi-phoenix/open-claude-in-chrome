// The tool list browser_batch runs its actions against (./official/batch.js reads it from
// ctx.availableTools). Repo glue.
//
// An entry is `{ name, inputSchema, execute(args, ctx) }` with the official result shape.
// The official tool bodies already have it. The tools this extension still implements itself
// (computer, upload_image, file_upload, gif_creator) answer with the MCP reply they send to the
// caller, so their text becomes `output` (or `error` when the reply is flagged as one) and
// their first image becomes `base64Image`.

import { toolSchemas } from "./official/tool-schemas.js";

const OWN_TOOLS = ["computer", "upload_image", "file_upload", "gif_creator"];

function fromMcp(reply) {
  const blocks = reply?.content ?? [];
  const text = blocks.filter((b) => b.type === "text").map((b) => b.text).join("\n");
  if (reply?.isError) return { error: text };
  const image = blocks.find((b) => b.type === "image");
  return {
    output: text,
    ...(image && { base64Image: image.data, imageFormat: image.mimeType?.split("/")[1] }),
  };
}

// `extra` is for the tools this project adds that already have the official shape (wait_for):
// complete entries, appended as they are.
export function batchTools({ official, handlers, extra = [] }) {
  const names = [...Object.keys(official), ...OWN_TOOLS.filter((name) => handlers[name])];
  return [
    ...names.map((name) => ({
      name,
      inputSchema: toolSchemas[name],
      execute: official[name] ?? (async (args) => fromMcp(await handlers[name](args))),
    })),
    ...extra,
  ];
}
