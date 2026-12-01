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

/**
 * The identifier `name`: not after a `.` (a property access; a spread `...name` is an identifier),
 * and not an object key (`{ name:` / `, name:`). A ternary `? name : x` is an identifier.
 */
function identifier(name) {
  const escaped = name.replace(/\$/g, "\\$");
  return new RegExp(`(?<![\\w$])(?<!(?<!\\.\\.)\\.)${escaped}(?![\\w$])(?!(?<=[{,]\\s*${escaped})\\s*:(?!:))`, "g");
}

/** Rename identifiers (not property names) by an explicit table. */
export function rename(text, table) {
  const names = Object.keys(table).sort((a, b) => b.length - a.length);
  for (const from of names) text = text.replace(identifier(from), table[from]);
  return text;
}

/** Like `rename`, but a table entry that matches nothing is an error: the official build changed. */
export function renameChecked(text, table) {
  for (const from of Object.keys(table)) {
    if (!identifier(from).test(text)) throw new Error(`rename: "${from}" does not occur; the official build changed`);
  }
  return rename(text, table);
}

/** Replace one exact snippet; throws unless it occurs exactly `count` times. */
export function replaceExact(text, from, to, count = 1) {
  const parts = text.split(from);
  if (parts.length - 1 !== count)
    throw new Error(`replaceExact: expected ${count} x ${JSON.stringify(from.slice(0, 60))}, found ${parts.length - 1}`);
  return parts.join(to);
}

/** Lines of `lines` starting at the first match of `start`. */
export function sliceFrom(lines, start) {
  const from = lines.findIndex((line) => start.test(line));
  if (from === -1) throw new Error(`anchor not found: ${start}`);
  return lines.slice(from);
}

/** Remove the lines from the first match of `start` up to (not including) the next match of `end`. */
export function dropBetween(text, start, end) {
  const lines = text.split("\n");
  const from = lines.findIndex((line) => start.test(line));
  if (from === -1) throw new Error(`dropBetween: start not found: ${start}`);
  const to = lines.findIndex((line, i) => i > from && end.test(line));
  if (to === -1) throw new Error(`dropBetween: end not found: ${end}`);
  return [...lines.slice(0, from), ...lines.slice(to)].join("\n");
}

/** Remove exactly the given consecutive lines (compared trimmed). */
export function dropLines(text, ...wanted) {
  const lines = text.split("\n");
  const at = lines.findIndex((_, i) => wanted.every((w, k) => lines[i + k]?.trim() === w));
  if (at === -1) throw new Error(`dropLines: not found: ${wanted[0]}`);
  lines.splice(at, wanted.length);
  return lines.join("\n");
}

/** Text of an object-literal member such as `execute: async (e, t) => {...},` at `indent`. */
export function member(lines, startRe, indent) {
  const from = lines.findIndex((line) => startRe.test(line));
  if (from === -1) throw new Error(`member start not found: ${startRe}`);
  const close = `${" ".repeat(indent)}},`;
  const to = lines.findIndex((line, i) => i > from && line === close);
  if (to === -1) throw new Error(`member end not found after ${startRe}`);
  return lines.slice(from, to + 1).join("\n");
}

/** Replace the one match of a regular expression; throws unless there is exactly one. */
export function replaceRe(text, re, to) {
  const g = new RegExp(re.source, re.flags.includes("g") ? re.flags : `${re.flags}g`);
  const hits = text.match(g)?.length ?? 0;
  if (hits !== 1) throw new Error(`replaceRe: expected 1 match of ${re}, found ${hits}`);
  return text.replace(re, to);
}
