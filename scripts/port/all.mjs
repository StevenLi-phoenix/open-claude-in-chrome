// Regenerate extension/official/*.js from an official Claude in Chrome build.
//
//   node scripts/port/all.mjs <dir-with-service.js-and-shared.js> [outDir]
//
// <dir> holds the beautified official bundles (see docs/parity.md):
//   service.js = assets/ShortcutExecutionService-*.js   shared.js = assets/SavedPromptsService-*.js
//   constants.js = assets/constants-*.js   accessibility-tree.js = assets/accessibility-tree.js-*
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { loadOfficial } from "./lib.mjs";
import * as redact from "./redact.mjs";
import * as capture from "./capture.mjs";
import * as tabs from "./tabs.mjs";
import * as navigate from "./navigate.mjs";
import * as javascript from "./javascript.mjs";
import * as batch from "./batch.mjs";
import * as schemas from "./schemas.mjs";
import * as page from "./page.mjs";
import { readFileSync } from "node:fs";

const [dir, out = join(dirname(fileURLToPath(import.meta.url)), "../../extension/official")] = process.argv.slice(2);
if (!dir) { console.error("usage: node scripts/port/all.mjs <dir> [outDir]"); process.exit(2); }
const official = { service: loadOfficial(join(resolve(dir), "service.js")), shared: loadOfficial(join(resolve(dir), "shared.js")), constants: loadOfficial(join(resolve(dir), "constants.js")), a11y: readFileSync(join(resolve(dir), "accessibility-tree.js"), "utf8") };

mkdirSync(out, { recursive: true });
for (const mod of [redact, capture, tabs, navigate, javascript, batch, schemas, page]) {
  for (const [name, text] of Object.entries(mod.port(official))) {
    writeFileSync(join(out, name), text);
    console.log(`wrote ${join(out, name)} (${text.split("\n").length} lines)`);
  }
}
