# Changelog

All notable changes to this project are documented here.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [1.1.0] - 2026-12-01

### Added
- `browser_batch` runs in the extension (it was listed by the host with no handler), using the official executor from Claude in Chrome 1.0.109.
- `navigate` takes `force` to leave a page that asks "Leave site?", and reports the prompt instead of hanging when it is not set.
- `docs/parity.md`: which tools run official code, what was cut, where this project differs, how to refresh.
- `scripts/port/`: regenerates `extension/official/` from a newer official build, with every cut asserted.
- `test/e2e/run.mjs`: the whole path in an isolated Chrome for Testing, plus unit tests for each ported file.
- `webNavigation` permission, used to wait for a navigation to arrive.

### Changed
- Tool schemas follow Claude Code CLI 2.1.331 (20 tools); `host` `npm test` checks them against the snapshot in `docs/parity/`.
- Tab tools, `navigate`, `resize_window`, `read_page`, `get_page_text`, `form_input`, `find`, `javascript_tool`, `read_console_messages` and `read_network_requests` run the code of Claude in Chrome 1.0.109 instead of this project's earlier versions.
- `javascript_tool` scrubs cookies, tokens and long secrets from its output and caps its length, as the official one does.
- The README no longer calls the project clean-room: part of the browser-control code is ported from the official extension.

### Removed
- The `shortcuts_list`, `shortcuts_execute` and `update_plan` stubs, which the official tool list no longer has.

## [1.0.0] - 2026-07-21

### Added
- First release: the MCP server, native messaging host and Manifest V3 extension, with the tools of Claude in Chrome.
