// Regenerate extension/official/*.js from an official Claude in Chrome build.
//
//   node scripts/port/all.mjs <dir-with-service.js-and-shared.js> [outDir]
//
// <dir> holds the beautified official bundles (see docs/parity.md):
//   service.js = assets/ShortcutExecutionService-*.js   shared.js = assets/SavedPromptsService-*.js
//   constants.js = assets/constants-*.js
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { loadOfficial } from "./lib.mjs";
import * as redact from "./redact.mjs";
import * as capture from "./capture.mjs";
import * as tabs from "./tabs.mjs";

const [dir, out = join(dirname(fileURLToPath(import.meta.url)), "../../extension/official")] = process.argv.slice(2);
if (!dir) { console.error("usage: node scripts/port/all.mjs <dir> [outDir]"); process.exit(2); }
const official = { service: loadOfficial(join(resolve(dir), "service.js")), shared: loadOfficial(join(resolve(dir), "shared.js")), constants: loadOfficial(join(resolve(dir), "constants.js")) };

mkdirSync(out, { recursive: true });
for (const mod of [redact, capture, tabs]) {
  for (const [name, text] of Object.entries(mod.port(official))) {
    writeFileSync(join(out, name), text);
    console.log(`wrote ${join(out, name)} (${text.split("\n").length} lines)`);
  }
}
