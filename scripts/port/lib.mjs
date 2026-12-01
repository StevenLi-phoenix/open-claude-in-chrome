// Helpers for porting code out of the official Claude in Chrome extension.
//
// The official bundle is minified. Beautify it first:
//   npx prettier --parser babel --print-width 100 \
//     <extension>/assets/ShortcutExecutionService-*.js > official.js
// then run one of the port scripts here against it. A port script copies a block of
// the official source verbatim (found by text anchors, not line numbers) and only
// renames top-level identifiers; it never changes logic. Minified names differ between
// builds, so the anchors and rename tables are per-build and must be re-checked when the
// official extension is updated.

import { readFileSync } from "node:fs";

export function loadOfficial(file) {
  return readFileSync(file, "utf8").split("\n");
}

/** Lines from the first match of `start` through the line before the first `end` match after it. */
export function between(lines, start, end) {
  const from = lines.findIndex((line) => start.test(line));
  if (from === -1) throw new Error(`start anchor not found: ${start}`);
  const to = lines.findIndex((line, i) => i > from && end.test(line));
  if (to === -1) throw new Error(`end anchor not found: ${end}`);
  return lines.slice(from, to).join("\n");
}

/** Rename identifiers (not property names) by an explicit table. */
export function rename(text, table) {
  const names = Object.keys(table).sort((a, b) => b.length - a.length);
  for (const from of names) {
    const escaped = from.replace(/\$/g, "\\$");
    const re = new RegExp(`(?<![\\w$.])${escaped}(?![\\w$])(?!\\s*:(?!:))`, "g");
    text = text.replace(re, table[from]);
  }
  return text;
}
