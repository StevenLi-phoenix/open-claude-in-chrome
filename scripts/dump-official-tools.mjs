#!/usr/bin/env node
// Snapshot the tool definitions of the official "Claude in Chrome" MCP server
// that ships inside the Claude Code binary.
//
//   node scripts/dump-official-tools.mjs [claude-binary] [out-dir]
//
// Speaks plain stdio MCP and sends exactly two requests, `initialize` and
// `tools/list`. No tool is ever called, so nothing happens in any browser.
// The snapshot is what host/test/parity.test.mjs checks our definitions
// against; see docs/parity.md for the refresh procedure.

import { spawn, execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const claude = process.argv[2] || "claude";
const outDir = process.argv[3] || path.join(repoRoot, "docs", "parity");
const TIMEOUT_MS = 20_000;

const version = execFileSync(claude, ["--version"], { encoding: "utf8" })
  .trim()
  .split(/\s+/)[0];

const child = spawn(claude, ["--claude-in-chrome-mcp"], {
  stdio: ["pipe", "pipe", "pipe"]
});
const send = (msg) => child.stdin.write(JSON.stringify(msg) + "\n");
const finish = (code) => {
  clearTimeout(timer);
  child.kill("SIGTERM");
  process.exit(code);
};

let stdout = "";
let stderr = "";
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
      const tools = msg.result?.tools;
      if (!Array.isArray(tools) || tools.length === 0) {
        console.error("tools/list returned no tools:", line.slice(0, 500));
        finish(1);
      }
      mkdirSync(outDir, { recursive: true });
      const file = path.join(outDir, `official-tools-${version}.json`);
      writeFileSync(
        file,
        JSON.stringify({ claudeCodeVersion: version, tools }, null, 2) + "\n"
      );
      console.log(`${tools.length} tools -> ${file}`);
      console.log(tools.map((t) => t.name).join(" "));
      finish(0);
    }
  }
});

const timer = setTimeout(() => {
  console.error(`no tools/list reply in ${TIMEOUT_MS}ms\n${stderr.slice(-1500)}`);
  finish(1);
}, TIMEOUT_MS);

send({
  jsonrpc: "2.0",
  id: 1,
  method: "initialize",
  params: {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "schema-dump", version: "0" }
  }
});
