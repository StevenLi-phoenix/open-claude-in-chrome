# Tests

Plain Node, no framework, no dependencies. Run them all:

```bash
for t in test/*.test.mjs; do node "$t" || break; done
```

Also `cd host && npm test` (schema parity, the host, and cancellation across the bridge) and `node test/e2e/run.mjs` (see below).

| File | Covers |
|---|---|
| `humanize-planners.test.mjs` | The pure planners in `extension/humanize/`. Asserts the invariants that make humanization safe: a click always lands exactly on its target (including 8×8px targets), typed text reassembles byte-identically (incl. unicode/emoji), scroll deltas sum to exactly the requested amount, key hold stays below the OS typematic initial delay, and a deliberate long hold renders the real auto-repeat sequence. |
| `humanize-executor.test.mjs` | The plan→CDP seam: runs the shipped `dispatchPlan` against a mock CDP layer and asserts the exact calls, their order (`keydown → insertText → keyup` per character), and per-tab cursor continuity. This is the layer that caught the missing shifted-digit key mappings. |
| `handlers.test.mjs` | Tool handlers against a mocked `chrome.*` API: that creating a tab never selects it or raises a window (#28), that `set_tab_focus` is quiet unless `focus_window` is set (#35), and the layered default/per-tab config with its storage scoping. |
| `redact.test.mjs` | The official redaction code (`extension/official/redact.js`): the behaviour this project relies on, so a refresh that changes it shows up here. |
| `capture.test.mjs` | The console and network tools (`extension/official/cdp-capture.js`, `console-network.js`) over a stubbed `chrome.*` API: CDP events go in, the replies are read back. |
| `tabs.test.mjs` | `tabs_context_mcp`, `tabs_create_mcp` and `tabs_close_mcp` (`extension/official/tabs.js`) over a stubbed `chrome.*` API. |
| `page.test.mjs` | `read_page`, `get_page_text`, `form_input` and `find` over canned page answers (the page-side halves are covered by the end-to-end run). |
| `navigate.test.mjs` | `navigate` and `resize_window` (`extension/official/navigate.js`) over a stubbed `chrome.*` API, including the "Leave site?" dialog policy armed around a navigation. |
| `javascript.test.mjs` | `javascript_tool` (`extension/official/javascript-tool.js`) over a stubbed `chrome.*` API and a scripted `Runtime.evaluate`. |
| `batch.test.mjs` | `browser_batch` (`extension/official/batch.js`) and `batchTools()`: sequential run, labelled output with images interleaved, the first error stops the batch, tab-group and nesting checks. |
| `wait-for.test.mjs` | `wait_for` (`extension/wait-for.js`): the polling loop over a fake clock (non-empty and changed results, timeout, interval, errors, retry after a navigation, cancellation), then over the official `javascript_tool` and as a `browser_batch` action; and that the host and the extension agree on its limits and parameters. |
| `audit-segments.test.mjs` | Segment derivation of the audit timeline: returning to a tab starts a new segment. |
| `e2e/run.mjs` | The whole path (MCP server, native host, extension) in an isolated Chrome for Testing with a throwaway profile: tabs, navigate, page tools, `javascript_tool`, console/network, `resize_window`, `computer` by ref, Leave-site, `browser_batch`, `wait_for` (including one 65-second wait; `OCIC_E2E_SKIP_LONG=1` skips it), back. Needs Chrome for Testing (`OCIC_E2E_CHROME`); never touches your own Chrome. Run it with `node test/e2e/run.mjs`. |

`_extract.mjs` pulls the functions under test out of `extension/background.js` by
brace-matching. That indirection is deliberate: `background.js` is a service
worker with no exports whose top level touches `chrome.*` immediately, so this
lets the tests exercise the shipped source instead of a copy that could drift.
