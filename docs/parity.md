# Parity with Claude in Chrome

This project follows two Anthropic releases:

| What | Version | Where it is used |
|---|---|---|
| Claude in Chrome extension | 1.0.109 (git hash `c62a56f09a565f119e4eac2faf443ac0666b5d0d`) | the code in `extension/official/` |
| Claude Code CLI | 2.1.331 | the tool schemas the model sees (`host/tool-definitions.js`, snapshot `docs/parity/official-tools-2.1.331.json`) |

Parity is held at two layers.

1. **Schemas.** `cd host && npm test` starts the real MCP server, lists its tools and compares them with the CLI snapshot. Every difference has to be named in `host/test/parity.test.mjs` with its reason, and a listed difference that disappears fails the test.
2. **Behaviour.** For the tools below, the code that runs in the browser is the official extension's code. It is not rewritten: `scripts/port/*.mjs` copy it out of the official bundle by text anchors, change only top-level names, and cut out the product features listed further down. Every cut is asserted (exact text or an exact match count), so a build that moved something makes the script fail instead of producing a different program.

The official code is proprietary to Anthropic. Only the browser-control parts are ported here, and only so that the tools behave the way the official ones do.

## What runs what

| Tool | Code | File |
|---|---|---|
| `tabs_context_mcp`, `tabs_create_mcp`, `tabs_close_mcp` | official | `extension/official/tabs.js` |
| `navigate` (incl. the "Leave site?" dialog policy), `resize_window` | official | `extension/official/navigate.js` |
| `read_page`, `get_page_text`, `form_input`, `find` | official, over the official accessibility tree | `extension/official/page-tools.js`, `find.js`, `accessibility-tree.js` |
| `javascript_tool` | official, with its result scrubbing and length limits | `extension/official/javascript-tool.js` |
| `read_console_messages`, `read_network_requests` | official capture and formatting, URL redaction | `extension/official/console-network.js`, `cdp-capture.js`, `redact.js` |
| `browser_batch` | official executor | `extension/official/batch.js`, tool list from `extension/batch-tools.js` |
| `computer` | this project: CDP input with the opt-in humanize layer, ref resolution, `save_to_disk` | `extension/background.js`, `extension/humanize/` |
| `upload_image`, `file_upload` | this project (see below) | `extension/background.js` |
| `gif_creator` | not implemented, replies with a stub message | `extension/background.js` |
| `switch_browser`, `list_connected_browsers`, `select_browser` | host side | `host/` |
| `wait_for` | this project, repeating the official `javascript_tool` (see below) | `extension/wait-for.js` |

Glue that is this project's own, and small: `extension/runtime.js` (the `host` registry the official files call into), `extension/cdp-capture.js` (the CDP transport under the official capture class), `extension/tab-manager.js` (one shared MCP tab group), `extension/tool-adapter.js` (official result to MCP reply), `extension/batch-tools.js` (the tool list for `browser_batch`).

## Refreshing from a newer build

```bash
# 1. the CLI's tool list, for the schema test and for browser_batch's argument coercion
node scripts/dump-official-tools.mjs            # writes docs/parity/official-tools-<cli version>.json

# 2. beautify the four bundles of the installed extension
#    (chrome://extensions -> Details -> ID, then
#     ~/Library/Application Support/Google/Chrome/<profile>/Extensions/<id>/<version>_0/assets/)
mkdir -p /tmp/official-pretty
npx prettier --parser babel --print-width 100 assets/ShortcutExecutionService-*.js > /tmp/official-pretty/service.js
npx prettier --parser babel --print-width 100 assets/SavedPromptsService-*.js      > /tmp/official-pretty/shared.js
npx prettier --parser babel --print-width 100 assets/constants-*.js                > /tmp/official-pretty/constants.js
npx prettier --parser babel --print-width 100 assets/accessibility-tree.js-*.js    > /tmp/official-pretty/accessibility-tree.js

# 3. regenerate extension/official/*.js
node scripts/port/all.mjs /tmp/official-pretty
```

Minified names differ between builds, so a script that no longer finds its anchor, or whose cut matches a different number of times, stops with a message naming it. Fix the anchor, compare the new official text with the old, regenerate, and run:

```bash
for t in test/*.test.mjs; do node "$t" || break; done
(cd host && npm test)
node test/e2e/run.mjs        # drives an isolated Chrome for Testing; never touches your own Chrome
```

`extension/official/*.js` is generated: change the script, not the file.

## What was left out of the official code

Not part of "an LLM controls Chrome", so cut:

- remote control: the cloud bridge, pairing, session scopes and per-session tab groups;
- telemetry and its timing probes;
- the permission manager and the per-site approval prompts;
- the domain-category blocklist (checked before and after every action);
- the tab indicators, the held-tab bookkeeping and the sidepanel (and the messages written for it);
- the screenshot-context bookkeeping that `computer` shares with `browser_batch`, and the action recorder behind `gif_creator`.

Flag-gated modes that the official extension ships off, kept off:

| Flag | Effect when on |
|---|---|
| `browser_mask_sensitive_fields` | values read from password and card fields are masked in `javascript_tool` output |
| `cic_js_dialog_plain_error` | `alert`/`confirm`/`prompt` boxes are handled and reported by the tools |
| `cic_navigate_short_wait` | a shorter wait for a new page after `navigate` |
| `cic_batch_stops_without_new_page` | `browser_batch` stops when a navigation did not arrive |

`navigateNewPageWaitMs` (a remote setting) is fixed at its default, 5000 ms.

## Where this project differs

- **MCP tab group.** One shared group, created in the background (`about:blank`, "MCP", blue, window not focused). The official extension creates one group per session, focused, "Claude (MCP)", yellow, on the new tab page.
- **`find`** uses the official local matcher only; the official model-ranked path needs model access this project does not have.
- **`resize_window`** is the official body; the repo's earlier window-state and diagnostic workaround is gone.
- **`navigate`** takes `force` (skip a page's "Leave site?" prompt). The official extension accepts it and tells the model to pass it, but the CLI schema omits it; the host schema carries it and `host/test/parity.test.mjs` lists it. The same holds for `get_page_text`'s `max_chars`.
- **Input (`computer`)** is this project's own. It has the same actions and parameters as the CLI schema (clicks, drag, type, key with `repeat`, scroll, `scroll_to`, `zoom`, `hover`, `modifiers`, `ref`, `save_to_disk`), but the official input layer (screenshot coordinate scaling, click interception checks, hidden-tab drawing, sensitive masking) is not ported. The official code for it is about 11,000 lines with its own bundled schema validator, and replacing it would also replace the opt-in humanized input that is built on this project's input layer.
- **`upload_image`** attaches to a file input by `ref` only (no drop at a coordinate), from a temp file with `DOM.setFileInputFiles`.
- **`file_upload`** takes `paths` on this machine. The official extension takes base64 `files` through the CLI and a list of session-approved paths; a 10 MB base64 payload does not fit the 1 MB native messaging limit from the host to the extension.
- **`gif_creator`** is not implemented: the official recorder is built on its screenshot pipeline and a vendored encoder.
- **`browser_batch`** items are checked against the MCP tab group before the first one runs, then run in order; the first error stops the batch and reports how many ran. Its progress callbacks, cancellation and navigation-blocked hooks are the sidepanel's and are absent. Items for `computer`, `upload_image`, `file_upload` and `gif_creator` go through this project's handlers and their reply text becomes the item's output.
- **Recorder.** `extension/recorder/capture.js` records `el.value` as typed text without masking password fields. That is separate from tool parity and is not changed by it.

## `wait_for`

Not an official tool. The official `javascript_tool` stops an evaluation after 40 seconds, so a model waiting on a page (a reply in a chat, a build finishing) calls it in a loop and spends a turn on every empty round. `wait_for` runs that loop in the extension: it calls the official `javascript_tool` with the caller's code once per `interval` (default 1 s) and replies when the result is non-empty (`until: "non_empty"`: anything but `undefined`, `null`, `false`, `0`, `""`, `[]`, `{}`), when it differs from the first result (`until: "changed"`), or when `timeout` passes (default 270 s, at most 3300 s). A timeout is an ordinary reply, not an error.

- Each check is a complete `javascript_tool` call, so the origin guard and the result scrubbing are the official ones. The reply is that tool's output with a first line saying how long the wait took; it has no tab context.
- The checks are sent from the extension over CDP. A timer inside the page would be throttled in a background tab and lost on a reload.
- An error ends the wait at once (the code throws, the tab is gone), except a check that lost its page to a navigation, which is retried up to three times in a row.
- The bridge allows the request its `timeout` on top of the usual 60 s (`requestTimeoutMs` in `host/tool-runtime.js`), and the MCP server sends a progress notification every 20 s when the client gave a `progressToken`: Claude Code drops a stdio tool call after 30 minutes without one.
- Cancelling is carried through: when the client cancels the call, or its session goes away, the host sends `tool_cancel` and the extension stops checking. This holds for every tool; `wait_for` and `browser_batch` are the ones that act on it.
- It is a `browser_batch` action as well (`extension/batch-tools.js`), and the batch's request is allowed the sum of its `wait_for` timeouts.

## Tests

| Test | Covers |
|---|---|
| `host` `npm test` | the schema snapshot (incl. `parity.test.mjs`), the MCP server and the native host, and cancellation across the bridge (`cancel.test.mjs`) |
| `test/*.test.mjs` | each ported file over a stubbed `chrome.*` API (`capture`, `tabs`, `page`, `navigate`, `javascript`, `batch`, `redact`) and the repo's own layers (`humanize-*`, `handlers`, `audit-segments`, `wait-for`) |
| `test/e2e/run.mjs` | the whole path (MCP server, native host, extension) in an isolated Chrome for Testing with a throwaway profile |
