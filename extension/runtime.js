// Glue shared by the generated official modules (./official/*) and background.js.
//
// This file is repo code, not a port. `host` is filled in by background.js with the few
// things the official code expects its surroundings to provide (a CDP sender, the MCP tab
// group); keeping it a plain object lets the generated modules stay free of any import of
// background.js.

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// chrome.scripting.executeScript. The official wrapper adds product bookkeeping (held-document
// checks, indicator hand-off); the call itself is this one.
export const executeScript = (details) => chrome.scripting.executeScript(details);

export const host = {
  // async (tabId, method, params, timeoutMs?) => result   attach-on-demand CDP command
  cdp: null,
  // async (tabId) => void                         attach the debugger to the tab if it is not yet
  ensureAttached: null,
  // async (tabId) => boolean                      is the tab in the MCP tab group
  isInGroup: null,
  // async () => number[]                          tab ids of the MCP tab group
  groupTabIds: null,
  // async (createIfEmpty) => void                 make sure the MCP tab group exists
  ensureTabGroup: null,
  // () => number | null                           chrome tab group id of the MCP group
  getTabGroupId: null,
};
