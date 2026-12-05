// Schema parity with the official Claude in Chrome.
//
// Starts the real mcp-server.js, asks it for tools/list, and compares the reply
// with the snapshot of the official server's reply in docs/parity/ (taken by
// scripts/dump-official-tools.mjs). Every difference must be listed below with
// its reason, and every listed difference must still exist, so the list cannot
// silently rot.
//
//   node test/parity.test.mjs

import { spawn } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const hostDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const parityDir = path.join(hostDir, "..", "docs", "parity");

// Tools this project adds on top of the official set.
const EXTRA_TOOLS = [
  "debug",
  "debug_timings",
  "get_config",
  "retranscribe_recording",
  "set_config",
  "set_tab_focus",
  "wait_for"
];

// "<tool>.description" | "<tool>.<param>" (param exists on one side only) |
// "<tool>.<param>.<schema key>"
const DIVERGENCES = {
  "computer.save_to_disk.description":
    "names the directory this project writes saved images to",
  "file_upload.description":
    "any local file may be uploaded; there is no notion of files shared with the session",
  "file_upload.paths.description": "same reason as file_upload.description",
  "get_page_text.max_chars":
    "the official extension accepts it and its truncation note tells the model to pass it, but the CLI schema omits it",
  "navigate.force":
    "the official extension accepts it and its \"Leave site?\" error tells the model to pass it, but the CLI schema omits it",
  "javascript_tool.action.const":
    "the only accepted value is also enforced by the schema"
};

function officialSnapshot() {
  const versionOf = (f) => f.match(/^official-tools-(.+)\.json$/)?.[1];
  const files = readdirSync(parityDir).filter(versionOf);
  if (files.length === 0) throw new Error(`no snapshot in ${parityDir}`);
  files.sort((a, b) =>
    versionOf(a).localeCompare(versionOf(b), undefined, { numeric: true })
  );
  return JSON.parse(readFileSync(path.join(parityDir, files.at(-1)), "utf8"));
}

function ourTools() {
  // A scratch endpoint with nothing listening: the server must be able to list
  // its tools without a browser, and this test must never reach a real one.
  const scratch = mkdtempSync(path.join(os.tmpdir(), "ocic-parity-"));
  const child = spawn(process.execPath, [path.join(hostDir, "mcp-server.js")], {
    env: { ...process.env, OCIC_PIPE: path.join(scratch, "bridge.sock") },
    stdio: ["pipe", "pipe", "pipe"]
  });
  const send = (msg) => child.stdin.write(JSON.stringify(msg) + "\n");

  return new Promise((resolve, reject) => {
    let stdout = "";
    let stderr = "";
    const finish = (fn, value) => {
      clearTimeout(timer);
      child.stdin.end();
      child.kill("SIGTERM");
      rmSync(scratch, { recursive: true, force: true });
      fn(value);
    };
    const timer = setTimeout(
      () => finish(reject, new Error(`no tools/list reply\n${stderr}`)),
      15_000
    );
    child.stderr.on("data", (d) => (stderr += d));
    child.stdout.on("data", (d) => {
      stdout += d;
      let idx;
      while ((idx = stdout.indexOf("\n")) !== -1) {
        const line = stdout.slice(0, idx);
        stdout = stdout.slice(idx + 1);
        let msg;
        try {
          msg = JSON.parse(line);
        } catch {
          continue;
        }
        if (msg.id === 1) {
          send({ jsonrpc: "2.0", method: "notifications/initialized" });
          send({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} });
        } else if (msg.id === 2) {
          if (msg.result) finish(resolve, msg.result.tools);
          else finish(reject, new Error(line));
        }
      }
    });
    send({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: {
        protocolVersion: "2025-06-18",
        capabilities: {},
        clientInfo: { name: "parity-test", version: "0" }
      }
    });
  });
}

// Drop what differs only in how the two sides generate JSON Schema.
function normalize(node) {
  if (Array.isArray(node)) return node.map(normalize);
  if (!node || typeof node !== "object") return node;
  const out = {};
  for (const key of Object.keys(node).sort()) {
    if (key === "$schema" || key === "additionalProperties") continue;
    out[key] =
      key === "required" && Array.isArray(node[key])
        ? [...node[key]].sort()
        : normalize(node[key]);
  }
  return out;
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function diffTool(ours, theirs) {
  const diffs = [];
  const name = theirs.name;
  const add = (where, a, b) => diffs.push({ where, ours: a, official: b });

  if (ours.description !== theirs.description) {
    add(`${name}.description`, ours.description, theirs.description);
  }
  const oursMeta = normalize(ours._meta ?? null);
  const theirsMeta = normalize(theirs._meta ?? null);
  if (!same(oursMeta, theirsMeta)) add(`${name}._meta`, oursMeta, theirsMeta);

  const a = normalize(ours.inputSchema);
  const b = normalize(theirs.inputSchema);
  const requiredA = a.required ?? [];
  const requiredB = b.required ?? [];
  if (!same(requiredA, requiredB)) add(`${name}.required`, requiredA, requiredB);

  const propsA = a.properties ?? {};
  const propsB = b.properties ?? {};
  for (const prop of new Set([...Object.keys(propsA), ...Object.keys(propsB)])) {
    if (!propsA[prop] || !propsB[prop]) {
      add(`${name}.${prop}`, propsA[prop], propsB[prop]);
      continue;
    }
    for (const key of new Set([
      ...Object.keys(propsA[prop]),
      ...Object.keys(propsB[prop])
    ])) {
      if (!same(propsA[prop][key], propsB[prop][key])) {
        add(`${name}.${prop}.${key}`, propsA[prop][key], propsB[prop][key]);
      }
    }
  }
  return diffs;
}

let failed = 0;
const check = (ok, label, detail) => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}`);
  if (!ok) {
    failed++;
    if (detail) console.log(detail);
  }
};

const official = officialSnapshot();
const ours = await ourTools();
const oursByName = new Map(ours.map((t) => [t.name, t]));
const officialNames = new Set(official.tools.map((t) => t.name));
console.log(`official snapshot: Claude Code ${official.claudeCodeVersion}`);

const missing = [...officialNames].filter((n) => !oursByName.has(n));
check(missing.length === 0, "every official tool is offered", `  missing: ${missing}`);

const extra = ours.map((t) => t.name).filter((n) => !officialNames.has(n)).sort();
check(
  same(extra, [...EXTRA_TOOLS].sort()),
  "the only extra tools are the listed ones",
  `  extra: ${extra}\n  listed: ${EXTRA_TOOLS}`
);

const used = new Set();
for (const theirs of official.tools) {
  const mine = oursByName.get(theirs.name);
  if (!mine) continue;
  const unexpected = diffTool(mine, theirs).filter((d) => {
    if (!(d.where in DIVERGENCES)) return true;
    used.add(d.where);
    return false;
  });
  check(
    unexpected.length === 0,
    `${theirs.name} matches`,
    unexpected
      .map(
        (d) =>
          `  ${d.where}\n    ours:     ${JSON.stringify(d.ours)}\n    official: ${JSON.stringify(d.official)}`
      )
      .join("\n")
  );
}

const stale = Object.keys(DIVERGENCES).filter((k) => !used.has(k));
check(stale.length === 0, "no listed divergence is stale", `  stale: ${stale}`);

console.log(failed ? `\n${failed} FAILED` : "\nschema parity holds");
process.exit(failed ? 1 : 0);
