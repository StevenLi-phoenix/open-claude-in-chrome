// The open-claude-in-chrome tool definitions, extracted as data so both the
// standard stdio MCP server (host/mcp-server.js) and the codemode + hybrid
// servers can register them without duplicating the schemas.
//
// Each entry is { name, description, paramShape, _meta? } where paramShape is
// the object literal of zod values passed to McpServer.registerTool().
// Wrapping it in z.object(paramShape) yields the full input schema.
//
// The tools shared with the official Claude in Chrome mirror its definitions;
// host/test/parity.test.mjs holds them to the snapshot in docs/parity/ and
// lists every deliberate difference.

import { z } from "zod";
import { zodToJsonSchema } from "zod-to-json-schema";

// wait_for's limits, in seconds. extension/wait-for.js enforces the same numbers (the
// extension cannot import from here); test/wait-for.test.mjs holds the two together.
export const WAIT_FOR_LIMITS = {
  defaultTimeoutS: 270,
  maxTimeoutS: 3300,
  defaultIntervalS: 1,
  minIntervalS: 0.2,
  maxIntervalS: 300
};

export const TOOLS = [
  {
    name: "tabs_context_mcp",
    description:
      "Get context information about the current MCP tab group. Returns all tab IDs inside the group if it exists. CRITICAL: You must get the context at least once before using other browser automation tools so you know what tabs exist. Each new conversation should create its own new tab (using tabs_create_mcp) rather than reusing existing tabs, unless the user explicitly asks to use an existing tab.",
    paramShape: {
      createIfEmpty: z
        .boolean()
        .optional()
        .describe(
          "Creates a new MCP tab group if none exists, creates a new Window with a new tab group containing an empty tab (which can be used for this conversation). If a MCP tab group already exists, this parameter has no effect."
        )
    }
  },
  {
    name: "tabs_create_mcp",
    description:
      "Creates a new empty tab in the MCP tab group. CRITICAL: You must get the context using tabs_context_mcp at least once before using other browser automation tools so you know what tabs exist. Tabs you create are yours to clean up: close each one with tabs_close_mcp as soon as you no longer need it, and close any that remain before finishing your task. Leave a tab open only if the user asked to see it or wants it kept open.",
    paramShape: {}
  },
  {
    name: "debug_timings",
    description:
      "Diagnostics: return the extension's per-tool-call timing ring buffer (javascript_tool entries carry preMs/evalMs splitting debugger-attach overhead from the Runtime.evaluate itself), plus a live snapshot of every MCP-group tab's scheduling-relevant state (active, audible, discarded, frozen, window state/focus). Survives service-worker restarts via storage.session. Use to localize latency anomalies: a large evalMs with a small preMs means the tab's renderer serviced the evaluation late.",
    paramShape: {
      limit: z.number().optional().describe("Max timing entries to return (default 200, cap 600)."),
      clear: z.boolean().optional().describe("Clear the buffer after reading.")
    }
  },
  {
    name: "tabs_close_mcp",
    description:
      "Close a tab in the MCP tab group by its ID. Use to clean up tabs you're done with. Only tabs in this session's group are closable; call tabs_context_mcp first to get valid IDs. If you close the group's last tab, Chrome auto-removes the group — the next tabs_context_mcp with createIfEmpty starts fresh.",
    paramShape: {
      tabId: z
        .number()
        .int()
        .describe(
          "The ID of the tab to close. Must be in this session's tab group. Get valid IDs from tabs_context_mcp."
        )
    }
  },
  {
    name: "navigate",
    description:
      "Navigate to a URL, or go forward/back in browser history. tabId may be omitted for URL navigation when calling navigate STANDALONE (not inside browser_batch): tabs_context_mcp{createIfEmpty:true} is called for you and the first tab in the session's group is navigated — its result is appended to this call's output so you have the tab list and ids for subsequent calls. Inside browser_batch, navigate (and other tools that act on a page) requires an explicit tabId. Pass an explicit tabId when you need a specific tab or when the session's group has multiple tabs whose state you must preserve. tabId is required for url:\"back\"/\"forward\". A tab opened for you this way is yours to clean up, the same as one from tabs_create_mcp: close it with tabs_close_mcp once you no longer need it and before finishing your task, unless the user asked to see it or wants it kept open.",
    paramShape: {
      url: z
        .string()
        .describe(
          'The URL to navigate to. Can be provided with or without protocol (defaults to https://). Use "forward" to go forward in history or "back" to go back in history.'
        ),
      tabId: z
        .number()
        .optional()
        .describe(
          "Tab ID to navigate. Must be a tab in the current group. If omitted for URL navigation when calling navigate standalone, tabs_context_mcp{createIfEmpty:true} is called for you. Required for url:\"back\"/\"forward\" and for navigate (and other tools that act on a page) inside browser_batch."
        ),
      force: z
        .boolean()
        .optional()
        .describe(
          'If the page shows a "Leave site?" dialog because of unsaved changes, discard those changes and navigate anyway. Defaults to false: navigation is blocked and an error is returned so you can decide first.'
        )
    }
  },
  {
    name: "computer",
    description:
      "Use a mouse and keyboard to interact with a web browser, and take screenshots. If you don't have a valid tab ID, use tabs_context_mcp first to get available tabs.\n* Whenever you intend to click on an element like an icon, you should consult a screenshot to determine the coordinates of the element before moving the cursor.\n* If you tried clicking on a program or link but it failed to load, even after waiting, try adjusting your click location so that the tip of the cursor visually falls on the element that you want to click.\n* Make sure to click any buttons, links, icons, etc with the cursor tip in the center of the element. Don't click boxes on their edges unless asked.",
    paramShape: {
      action: z
        .enum([
          "left_click",
          "right_click",
          "type",
          "screenshot",
          "wait",
          "scroll",
          "key",
          "left_click_drag",
          "double_click",
          "triple_click",
          "zoom",
          "scroll_to",
          "hover"
        ])
        .describe(
          "The action to perform:\n* `left_click`: Click the left mouse button at the specified coordinates.\n* `right_click`: Click the right mouse button at the specified coordinates to open context menus.\n* `double_click`: Double-click the left mouse button at the specified coordinates.\n* `triple_click`: Triple-click the left mouse button at the specified coordinates.\n* `type`: Type a string of text.\n* `screenshot`: Take a screenshot of the screen.\n* `wait`: Wait for a specified number of seconds.\n* `scroll`: Scroll up, down, left, or right at the specified coordinates.\n* `key`: Press a specific keyboard key.\n* `left_click_drag`: Drag from start_coordinate to coordinate.\n* `zoom`: Take a screenshot of a specific region for closer inspection.\n* `scroll_to`: Scroll an element into view using its element reference ID from read_page or find tools.\n* `hover`: Move the mouse cursor to the specified coordinates or element without clicking. Useful for revealing tooltips, dropdown menus, or triggering hover states."
        ),
      tabId: z
        .number()
        .describe(
          "Tab ID to execute the action on. Must be a tab in the current group. Use tabs_context_mcp first if you don't have a valid tab ID."
        ),
      coordinate: z
        .array(z.number())
        .min(2)
        .max(2)
        .optional()
        .describe(
          "(x, y): The x (pixels from the left edge) and y (pixels from the top edge) coordinates. Required for `left_click`, `right_click`, `double_click`, `triple_click`, and `scroll`. For `left_click_drag`, this is the end position."
        ),
      duration: z
        .number()
        .min(0)
        .max(10)
        .optional()
        .describe(
          "The number of seconds to wait. Required for `wait`. Maximum 10 seconds."
        ),
      modifiers: z
        .string()
        .optional()
        .describe(
          'Modifier keys for click actions. Supports: "ctrl", "shift", "alt", "cmd" (or "meta"), "win" (or "windows"). Can be combined with "+" (e.g., "ctrl+shift", "cmd+alt"). Optional.'
        ),
      ref: z
        .string()
        .optional()
        .describe(
          'Element reference ID from read_page or find tools (e.g., "ref_1", "ref_2"). Required for `scroll_to` action. Can be used as alternative to `coordinate` for click actions.'
        ),
      region: z
        .array(z.number())
        .min(4)
        .max(4)
        .optional()
        .describe(
          "(x0, y0, x1, y1): The rectangular region to capture for `zoom`. Coordinates define a rectangle from top-left (x0, y0) to bottom-right (x1, y1) in pixels from the viewport origin. Required for `zoom` action. Useful for inspecting small UI elements like icons, buttons, or text."
        ),
      repeat: z
        .number()
        .min(1)
        .max(100)
        .optional()
        .describe(
          "Number of times to repeat the key sequence. Only applicable for `key` action. Must be a positive integer between 1 and 100. Default is 1. Useful for navigation tasks like pressing arrow keys multiple times."
        ),
      scroll_direction: z
        .enum(["up", "down", "left", "right"])
        .optional()
        .describe("The direction to scroll. Required for `scroll`."),
      scroll_amount: z
        .number()
        .min(1)
        .max(10)
        .optional()
        .describe(
          "The number of scroll wheel ticks. Optional for `scroll`, defaults to 3."
        ),
      start_coordinate: z
        .array(z.number())
        .min(2)
        .max(2)
        .optional()
        .describe("(x, y): The starting coordinates for `left_click_drag`."),
      text: z
        .string()
        .optional()
        .describe(
          "The text to type (for `type` action) or the key(s) to press (for `key` action). For `key` action: Provide space-separated keys (e.g., \"Backspace Backspace Delete\"). Supports keyboard shortcuts using the platform's modifier key (use \"cmd\" on Mac, \"ctrl\" on Windows/Linux, e.g., \"cmd+a\" or \"ctrl+a\" for select all). Page zoom shortcuts (e.g. \"cmd+=\", \"ctrl+-\", \"cmd+0\") are not supported and will return an error - use the `zoom` action to magnify a region of the page instead."
        ),
      save_to_disk: z
        .boolean()
        .optional()
        .describe(
          "For screenshot/zoom actions: save the image to disk so it can be attached to a message for the user. Returns the saved path in the tool result. Only set this when you intend to share the image — screenshots you're just looking at don't need saving. Files are written under ~/.config/open-claude-in-chrome/screenshots/."
        ),
      scale: z
        .number()
        .min(0.1)
        .max(1)
        .optional()
        .describe(
          "For `screenshot` and `zoom` only. Scale factor in [0.1, 1] for the returned image; 1 (default) uses the full image token budget, 0.5 returns an image at half the width and height (~quarter of the tokens). Coordinates are ALWAYS in the full-resolution coordinate frame (reported with every scaled screenshot), never in the scaled image's own pixels. Requires a Claude in Chrome extension version that supports scale; older extensions return the full-size image."
        )
    }
  },
  {
    name: "find",
    description:
      'Find elements on the page using natural language. Can search for elements by their purpose (e.g., "search bar", "login button") or by text content (e.g., "organic mango product"). Returns up to 20 matching elements with references that can be used with other tools. If more than 20 matches exist, you\'ll be notified to use a more specific query. If you don\'t have a valid tab ID, use tabs_context_mcp first to get available tabs.',
    paramShape: {
      query: z
        .string()
        .describe(
          'Natural language description of what to find (e.g., "search bar", "add to cart button", "product title containing organic")'
        ),
      tabId: z
        .number()
        .describe(
          "Tab ID to search in. Must be a tab in the current group. Use tabs_context_mcp first if you don't have a valid tab ID."
        )
    }
  },
  {
    name: "form_input",
    description:
      "Set values in form elements using element reference ID from the read_page tool. If you don't have a valid tab ID, use tabs_context_mcp first to get available tabs.",
    paramShape: {
      ref: z
        .string()
        .describe(
          'Element reference ID from the read_page tool (e.g., "ref_1", "ref_2")'
        ),
      value: z
        .union([z.string(), z.boolean(), z.number()])
        .describe(
          "The value to set. For checkboxes use boolean, for selects use option value or text, for other inputs use appropriate string/number"
        ),
      tabId: z
        .number()
        .describe(
          "Tab ID to set form value in. Must be a tab in the current group. Use tabs_context_mcp first if you don't have a valid tab ID."
        )
    }
  },
  {
    name: "get_page_text",
    _meta: { "anthropic/maxResultSizeChars": 60000 },
    description:
      "Extract raw text content from the page, prioritizing article content. Ideal for reading articles, blog posts, or other text-heavy pages. Returns plain text without HTML formatting. If you don't have a valid tab ID, use tabs_context_mcp first to get available tabs.",
    paramShape: {
      tabId: z
        .number()
        .describe(
          "Tab ID to extract text from. Must be a tab in the current group. Use tabs_context_mcp first if you don't have a valid tab ID."
        ),
      max_chars: z
        .number()
        .optional()
        .describe(
          "Maximum characters for output (default: 50000). Set to a higher value if your client can handle large outputs."
        )
    }
  },
  {
    name: "gif_creator",
    description:
      "Manage GIF recording and export for browser automation sessions. Control when to start/stop recording browser actions (clicks, scrolls, navigation), then export as an animated GIF with visual overlays (click indicators, action labels, progress bar, watermark). All operations are scoped to the tab's group. When starting recording, take a screenshot immediately after to capture the initial state as the first frame. When stopping recording, take a screenshot immediately before to capture the final state as the last frame. For export, either provide 'coordinate' to drag/drop upload to a page element, or set 'download: true' to download the GIF.",
    paramShape: {
      action: z
        .enum(["start_recording", "stop_recording", "export", "clear"])
        .describe(
          "Action to perform: 'start_recording' (begin capturing), 'stop_recording' (stop capturing but keep frames), 'export' (generate and export GIF), 'clear' (discard frames)"
        ),
      tabId: z
        .number()
        .describe("Tab ID to identify which tab group this operation applies to"),
      download: z
        .boolean()
        .optional()
        .describe(
          "Always set this to true for the 'export' action only. This causes the gif to be downloaded in the browser."
        ),
      filename: z
        .string()
        .optional()
        .describe(
          "Optional filename for exported GIF (default: 'recording-[timestamp].gif'). For 'export' action only."
        ),
      options: z
        .object({
          showClickIndicators: z
            .boolean()
            .optional()
            .describe("Show orange circles at click locations (default: true)"),
          showDragPaths: z
            .boolean()
            .optional()
            .describe("Show red arrows for drag actions (default: true)"),
          showActionLabels: z
            .boolean()
            .optional()
            .describe("Show black labels describing actions (default: true)"),
          showProgressBar: z
            .boolean()
            .optional()
            .describe("Show orange progress bar at bottom (default: true)"),
          showWatermark: z
            .boolean()
            .optional()
            .describe("Show Claude logo watermark (default: true)"),
          quality: z
            .number()
            .optional()
            .describe(
              "GIF compression quality, 1-30 (lower = better quality, slower encoding). Default: 10"
            )
        })
        .optional()
        .describe(
          "Optional GIF enhancement options for 'export' action. Properties: showClickIndicators (bool), showDragPaths (bool), showActionLabels (bool), showProgressBar (bool), showWatermark (bool), quality (number 1-30). All default to true except quality (default: 10)."
        )
    }
  },
  {
    name: "javascript_tool",
    _meta: { "anthropic/maxResultSizeChars": 60000 },
    description:
      "Execute JavaScript code in the context of the current page. The code runs in the page's context and can interact with the DOM, window object, and page variables. Returns the result of the last expression or any thrown errors. If you don't have a valid tab ID, use tabs_context_mcp first to get available tabs.",
    paramShape: {
      action: z
        .literal("javascript_exec")
        .describe("Must be set to 'javascript_exec'"),
      text: z
        .string()
        .describe(
          "The JavaScript code to execute. Evaluated in the page context with REPL semantics: top-level `await` works, and the result of the last expression is returned automatically — write the expression you want (e.g. `window.myData.value`, or `await fetch(url).then(r=>r.json())`) rather than `return ...`. You can access and modify the DOM, call page functions, and interact with page variables."
        ),
      tabId: z
        .number()
        .describe(
          "Tab ID to execute the code in. Must be a tab in the current group. Use tabs_context_mcp first if you don't have a valid tab ID."
        )
    }
  },
  {
    name: "wait_for",
    _meta: { "anthropic/maxResultSizeChars": 60000 },
    description:
      "Wait for something to happen on a page: block until a JavaScript check returns a non-empty result, then return that result. Use this instead of calling javascript_tool in a loop, or sleeping, whenever you are waiting on page state: a new chat message, a job or upload finishing, an element or text appearing, the URL changing. One call can wait up to 55 minutes and costs a single turn, and it keeps working while the tab is in the background. The code runs the way javascript_tool runs it (same semantics, same result format), once per `interval`, and the call returns as soon as the result is anything other than undefined, null, false, 0, \"\", [] or {}. So write the check to return what you want to read and nothing while there is none, e.g. the array of messages newer than the last ID you handled: `[...document.querySelectorAll('li[data-id]')].filter(li => Number(li.dataset.id) > 1041).map(li => li.innerText)`. When the timeout passes first, the call still returns normally and says so; call it again to keep waiting. Also works as a browser_batch action (click, wait_for the outcome, screenshot).",
    paramShape: {
      tabId: z
        .number()
        .describe(
          "Tab ID to watch. Must be a tab in the current group. Use tabs_context_mcp first if you don't have a valid tab ID."
        ),
      text: z
        .string()
        .describe(
          "The JavaScript check, evaluated in the page on every check like javascript_tool's `text` (the last expression is the result, top-level `await` works). It runs many times: keep it read-only and cheap, and keep your own cursor in it (the last ID or count you already handled) so the call returns only what is new."
        ),
      until: z
        .enum(["non_empty", "changed"])
        .optional()
        .describe(
          "\"non_empty\" (default): return when the result is non-empty. \"changed\": return when the result differs from what the first check returned, with both values; use it with a plain reading such as `document.querySelector('#status').innerText`."
        ),
      timeout: z
        .number()
        .optional()
        .describe(
          `Seconds to wait before giving up. Default ${WAIT_FOR_LIMITS.defaultTimeoutS}, max ${WAIT_FOR_LIMITS.maxTimeoutS}.`
        ),
      interval: z
        .number()
        .optional()
        .describe(
          `Seconds between checks. Default ${WAIT_FOR_LIMITS.defaultIntervalS}. Raise it when the check makes a network request.`
        )
    }
  },
  {
    name: "read_console_messages",
    description:
      "Read browser console messages (console.log, console.error, console.warn, etc.) from a specific tab. Useful for debugging JavaScript errors, viewing application logs, or understanding what's happening in the browser console. Returns console messages from the current domain only. If you don't have a valid tab ID, use tabs_context_mcp first to get available tabs. IMPORTANT: Always provide a pattern to filter messages - without a pattern, you may get too many irrelevant messages.",
    paramShape: {
      tabId: z
        .number()
        .describe(
          "Tab ID to read console messages from. Must be a tab in the current group. Use tabs_context_mcp first if you don't have a valid tab ID."
        ),
      pattern: z
        .string()
        .optional()
        .describe(
          "Regex pattern to filter console messages. Only messages matching this pattern will be returned (e.g., 'error|warning' to find errors and warnings, 'MyApp' to filter app-specific logs). You should always provide a pattern to avoid getting too many irrelevant messages."
        ),
      limit: z
        .number()
        .optional()
        .describe(
          "Maximum number of messages to return. Defaults to 100. Increase only if you need more results."
        ),
      onlyErrors: z
        .boolean()
        .optional()
        .describe(
          "If true, only return error and exception messages. Default is false (return all message types)."
        ),
      clear: z
        .boolean()
        .optional()
        .describe(
          "If true, clear the console messages after reading to avoid duplicates on subsequent calls. Default is false."
        )
    }
  },
  {
    name: "read_network_requests",
    description:
      "Read HTTP network requests (XHR, Fetch, documents, images, etc.) from a specific tab. Useful for debugging API calls, monitoring network activity, or understanding what requests a page is making. Returns all network requests made by the current page, including cross-origin requests. Requests are automatically cleared when the page navigates to a different domain. If you don't have a valid tab ID, use tabs_context_mcp first to get available tabs.",
    paramShape: {
      tabId: z
        .number()
        .describe(
          "Tab ID to read network requests from. Must be a tab in the current group. Use tabs_context_mcp first if you don't have a valid tab ID."
        ),
      urlPattern: z
        .string()
        .optional()
        .describe(
          "Optional URL pattern to filter requests. Only requests whose URL as listed (auth values shown as REDACTED) contains this string will be returned (e.g., '/api/' to filter API calls, 'example.com' to filter by domain)."
        ),
      limit: z
        .number()
        .optional()
        .describe(
          "Maximum number of requests to return. Defaults to 100. Increase only if you need more results."
        ),
      clear: z
        .boolean()
        .optional()
        .describe(
          "If true, clear the network requests after reading to avoid duplicates on subsequent calls. Default is false."
        )
    }
  },
  {
    name: "read_page",
    _meta: { "anthropic/maxResultSizeChars": 60000 },
    description:
      "Get an accessibility tree representation of elements on the page. By default returns all elements including non-visible ones. Output is limited to 50000 characters by default. If the output exceeds this limit it is truncated at a line boundary, with a note giving the full size — pass a larger max_chars, or use depth/ref_id to focus on part of the page. Optionally filter for only interactive elements. If you don't have a valid tab ID, use tabs_context_mcp first to get available tabs.",
    paramShape: {
      tabId: z
        .number()
        .describe(
          "Tab ID to read from. Must be a tab in the current group. Use tabs_context_mcp first if you don't have a valid tab ID."
        ),
      filter: z
        .enum(["interactive", "all"])
        .optional()
        .describe(
          'Filter elements: "interactive" for buttons/links/inputs only, "all" for all elements including non-visible ones (default: all elements)'
        ),
      depth: z
        .number()
        .optional()
        .describe(
          "Maximum depth of the tree to traverse (default: 15). Use a smaller depth if output is too large."
        ),
      ref_id: z
        .string()
        .optional()
        .describe(
          "Reference ID of a parent element to read. Will return the specified element and all its children. Use this to focus on a specific part of the page when output is too large."
        ),
      max_chars: z
        .number()
        .optional()
        .describe(
          "Maximum characters for output (default: 50000). Set to a higher value if your client can handle large outputs."
        )
    }
  },
  {
    name: "resize_window",
    description:
      "Resize the current browser window to specified dimensions. Useful for testing responsive designs or setting up specific screen sizes. If you don't have a valid tab ID, use tabs_context_mcp first to get available tabs.",
    paramShape: {
      width: z.number().describe("Target window width in pixels"),
      height: z.number().describe("Target window height in pixels"),
      tabId: z
        .number()
        .describe(
          "Tab ID to get the window for. Must be a tab in the current group. Use tabs_context_mcp first if you don't have a valid tab ID."
        )
    }
  },
  {
    name: "switch_browser",
    description:
      "Send a connection request to every Chrome browser with the extension installed and wait (up to 2 minutes) for the user to click 'Connect' in the one they want to use. The user can name the browser when they connect. Use this when the user wants to pick the browser themselves from inside Chrome rather than choosing from a list; otherwise prefer select_browser with a known deviceId.",
    paramShape: {}
  },
  {
    name: "list_connected_browsers",
    description:
      "List all Chrome browsers (extension instances) currently connected to this account. Returns each browser's deviceId, display name, OS platform, isLocal (its OS matches this computer's, a weak hint), when known onThisComputer (it is, or recently was, running on this computer), and inUse on the browser this session's actions go to when that is settled. When the user needs to choose a browser, use this to present the choices before select_browser. You do not need to call this before using the browser: when one browser is connected, or one was already chosen for this session, browser tools just work. Only if a browser tool reports that several browsers are connected and none is selected, or the user asks to change browsers, ask with the AskUserQuestion tool: one option per connected browser, the ones on this computer first (display name as the label, deviceId in parentheses), plus a final option labeled exactly: \"Open a confirmation screen in every connected Chrome extension and let me select the right one there.\" Then call select_browser with the chosen deviceId, or switch_browser for the final option. Never pick one yourself.",
    paramShape: {}
  },
  {
    name: "select_browser",
    description:
      "Select a specific Chrome browser by deviceId for browser automation, without broadcasting a pairing request. Use this after list_connected_browsers when the user has chosen one from the list.",
    paramShape: {
      deviceId: z
        .string()
        .describe("The deviceId from list_connected_browsers.")
    }
  },
  {
    name: "browser_batch",
    _meta: { "anthropic/maxResultSizeChars": 60000 },
    description:
      "Execute a sequence of browser tool calls in ONE round trip. Each item is {name, input} where input is exactly what you'd pass to that tool standalone. Actions execute SEQUENTIALLY (not in parallel) and stop on the first error. Use this tool extensively to quickly execute work whenever you can predict two or more steps ahead — e.g. navigate, click a field, type, press Return, screenshot. Each tool's own permission check runs per item — if an action navigates to a domain without permission, the next item's check fails and the batch stops. Screenshots and other images are returned interleaved with outputs; coordinates you write in THIS batch refer to the screenshot taken BEFORE this call. browser_batch cannot be nested.",
    paramShape: {
      actions: z
        .array(
          z.object({
            name: z
              .string()
              .describe("Tool name (e.g. computer, navigate, find, tabs_create_mcp). browser_batch cannot be nested."),
            input: z
              .record(z.any())
              .describe("That tool's input — same shape you'd pass when calling it directly.")
          })
        )
        .min(1)
        .describe(
          "List of tool calls to execute sequentially. Example: [{\"name\":\"computer\",\"input\":{\"action\":\"left_click\",\"coordinate\":[100,200],\"tabId\":123}},{\"name\":\"computer\",\"input\":{\"action\":\"type\",\"text\":\"hello\",\"tabId\":123}},{\"name\":\"navigate\",\"input\":{\"url\":\"https://example.com\",\"tabId\":123}}]"
        )
    }
  },
  {
    name: "debug",
    description:
      "Read what this extension actually did, in one timestamped stream. This holds what tool responses deliberately LEAVE OUT — never a copy of them: the arguments a call was made with, what a click landed on even when it landed correctly and the response stayed silent, the coordinate space a screenshot was captured in, CDP commands and their durations, and input dispatches that failed after the send returned. Use it to verify an action had the effect you intended, or to find where time went, rather than inferring either from a result that reads the same whether it worked or not. Reports its own limits on every read: how many events were dropped, and how far back the buffer reaches, so a short log is never mistaken for a quiet system.",
    paramShape: {
      limit: z
        .number()
        .optional()
        .describe("How many of the most recent matching events to show (default 100, max 1000)."),
      kind: z
        .enum(["tool", "cdp", "input", "hit", "port", "wait"])
        .optional()
        .describe(
          'Only this kind of event. "tool" = calls in and out with their result line; "cdp" = protocol commands and durations; "input" = dispatched mouse/cursor events with coordinates; "hit" = what a click landed on; "port" = native host connect/disconnect; "wait" = a wait_for starting and how it ended.'
        ),
      filter: z
        .string()
        .optional()
        .describe(
          'Free-form match over each event, as a regex (falls back to plain substring if it will not compile). Examples: "mousePressed", "WARNING", "left_click|type".'
        ),
      tabId: z.number().optional().describe("Only events for this tab."),
      since_ms: z
        .number()
        .optional()
        .describe("Only events from the last N milliseconds — e.g. 5000 to see just what the last action did."),
      clear: z
        .boolean()
        .optional()
        .describe("Empty the buffer after reading, so the next read starts clean around one action.")
    }
  },
  {
    name: "get_config",
    description:
      "Read the browser-automation settings this extension honors. Returns the default config (applies to every tab), any per-tab overrides, and a catalog of recognized settings with what each one does — that catalog is the source of truth, so read it before setting anything. Pass tabId to also see the config that actually applies to that tab (per-tab override merged over the default).",
    paramShape: {
      tabId: z
        .number()
        .optional()
        .describe(
          "Optional. Also report the effective config for this tab (its override merged over the default)."
        )
    }
  },
  {
    name: "set_config",
    description:
      "Change a browser-automation setting. Call get_config first to see the recognized settings and what they do. Omit tabId to set the default for every tab, or pass tabId to override the setting for that one tab only (per-tab overrides win, and are dropped when the tab closes). Pass value: null to clear a setting and fall back to the default. Settings persist, so a default you set stays on until you change it.",
    paramShape: {
      key: z
        .string()
        .describe("Setting name, as listed by get_config (e.g. \"humanize\")."),
      value: z
        .union([z.boolean(), z.number(), z.string(), z.null()])
        .describe("New value for the setting. Use null to clear it."),
      tabId: z
        .number()
        .optional()
        .describe(
          "Optional. Scope this change to a single tab instead of changing the default for all tabs."
        )
    }
  },
  {
    name: "set_tab_focus",
    description:
      "Bring a tab to the user's attention: make it the selected tab in its window, and optionally raise that window in front of every other application. Browser automation never needs this — every tool drives background tabs normally, and nothing else here selects a tab or steals focus — so this is yours to use at your discretion, when the user should actually be looking at something. Reach for it when: they asked to be kept in the loop or told about problems and you hit something worth their eyes; you need a decision or confirmation before doing something consequential or irreversible; you have finished something they are waiting to see; or the page only behaves correctly while its tab is visible (media playback, visibility-dependent apps, timers that throttle in the background). Default to not calling it — routine progress does not warrant an interruption.",
    paramShape: {
      tabId: z
        .number()
        .describe(
          "Tab ID to surface. Must be a tab in the current group. Use tabs_context_mcp if you don't have a valid tab ID."
        ),
      focus_window: z
        .boolean()
        .optional()
        .describe(
          "Also raise the browser window above every other application, interrupting whatever the user is doing right now, in whatever app they are in. Use when the interruption is genuinely warranted; leave false (default) to select the tab quietly so they see it whenever they next look at the browser."
        )
    }
  },
  {
    name: "upload_image",
    description:
      "Upload a screenshot you took with the computer tool's screenshot action to a file input or drag & drop target. Screenshot IDs expire a few minutes after capture, so take the screenshot of what you want to upload right before uploading. Don't reuse an ID that an upload already failed with: to retry, take a new screenshot of the same content, and retry that upload at most once (never after the user declined). This tool cannot upload user-attached images or other files; use file_upload with the file's path for those, if that tool is available. Supports two approaches: (1) ref - for targeting specific elements, especially hidden file inputs, (2) coordinate - for drag & drop to visible locations like Google Docs. Provide either ref or coordinate, not both.",
    paramShape: {
      imageId: z
        .string()
        .describe(
          "ID of a screenshot from the computer tool's screenshot action, taken shortly before this call. IDs of user-attached images are not accepted."
        ),
      tabId: z
        .number()
        .describe(
          "Tab ID where the target element is located. This is where the image will be uploaded to."
        ),
      ref: z
        .string()
        .optional()
        .describe(
          "Element reference ID from read_page or find tools (e.g., \"ref_1\", \"ref_2\"). Use this for file inputs (especially hidden ones) or specific elements. Provide either ref or coordinate, not both."
        ),
      filename: z
        .string()
        .optional()
        .describe(
          'Optional filename for the uploaded file (default: "image.png")'
        ),
      coordinate: z
        .array(z.number())
        .optional()
        .describe(
          "Viewport coordinates [x, y] for drag & drop to a visible location. Use this for drag & drop targets like Google Docs. Provide either ref or coordinate, not both."
        )
    }
  },
  {
    name: "retranscribe_recording",
    description:
      "Re-run transcription for a saved recording whose transcript failed at stop (e.g. a transient OpenAI error). Re-assembles the durable audio segments, re-transcribes them, and patches trace.json on disk, overwriting the previous transcript. Returns the updated transcript status and utterance count. Constraints: only works for the MOST RECENT recording recorded after this feature shipped (a newer recording clears the in-browser audio store; older sessions lack the segment anchors needed to map timestamps). Only call it to recover a recording whose transcript actually failed — re-running on a good one replaces the transcript with a fresh result and could worsen it if OpenAI is currently failing.",
    paramShape: {
      recording_id: z
        .string()
        .describe(
          "The recording_id shown in the bundle path after a recording_complete notification (e.g. the timestamp-based id)."
        )
    }
  },
  {
    name: "file_upload",
    description:
      "Upload one or more local files (by absolute path) to a file input element on the page. Use read_page or find to locate the <input type=\"file\">, then pass its ref — do not click file inputs, which opens a native picker you cannot see. Each file must already exist on this machine (the same machine as the browser); the real path is passed straight to the browser, no staging. Keep the combined size of all files in a single call under ~10 MB.",
    paramShape: {
      paths: z
        .array(z.string())
        .describe(
          "Absolute paths to the files to upload (e.g., ['/home/user/report.pdf']). Each file must already exist on this machine."
        ),
      ref: z
        .string()
        .describe(
          'Element reference ID of the file input from read_page or find tools (e.g., "ref_1", "ref_2").'
        ),
      tabId: z
        .number()
        .describe(
          "Tab ID where the file input is located. Use tabs_context_mcp first if you don't have a valid tab ID."
        )
    }
  }
];

/**
 * Convert a tool's paramShape to a JSON Schema object suitable for
 * MCP tools/list, codemode TS-API generation, etc.
 */
export function toolInputJsonSchema(tool) {
  const schema = zodToJsonSchema(z.object(tool.paramShape), {
    target: "openApi3",
    $refStrategy: "none"
  });
  // zodToJsonSchema wraps with $schema by default; strip it for cleanliness
  if (schema && typeof schema === "object") {
    delete schema.$schema;
  }
  return schema;
}

export function toolsAsJsonSchemaList() {
  return TOOLS.map((t) => ({
    name: t.name,
    description: t.description,
    inputSchema: toolInputJsonSchema(t),
    ...(t._meta ? { _meta: t._meta } : {})
  }));
}

// --- In-process TS-API generator (no workerd needed) -------------------------
//
// Used by the codemode + hybrid MCP servers to build execute_code's
// description synchronously at startup, so server.connect(stdio) can happen
// before wrangler is ready. Mirrors the output shape of
// @cloudflare/codemode's generateTypesFromJsonSchema closely enough for the
// model: namespaced declare const + per-tool JSDoc + per-param descriptions.

function pascal(name) {
  return name
    .replace(/[^a-zA-Z0-9]+/g, "_")
    .split("_")
    .filter(Boolean)
    .map((s) => s[0].toUpperCase() + s.slice(1))
    .join("");
}

function escapeJsdoc(s) {
  return String(s).replace(/\*\//g, "*\\/");
}

function tsType(schema) {
  if (!schema || typeof schema !== "object") return "unknown";
  if (Array.isArray(schema.enum) && schema.enum.length > 0) {
    return schema.enum.map((v) => JSON.stringify(v)).join(" | ");
  }
  if (schema.const !== undefined) return JSON.stringify(schema.const);
  if (schema.anyOf || schema.oneOf) {
    const variants = (schema.anyOf || schema.oneOf).map(tsType);
    return variants.join(" | ");
  }
  switch (schema.type) {
    case "string":
      return "string";
    case "integer":
    case "number":
      return "number";
    case "boolean":
      return "boolean";
    case "array":
      return `(${tsType(schema.items || {})})[]`;
    case "object": {
      const required = new Set(schema.required || []);
      const props = schema.properties || {};
      // An open-ended object (browser_batch's actions[].input) has no fields
      // to list.
      if (Object.keys(props).length === 0) return "Record<string, unknown>";
      const fields = Object.entries(props).map(([k, v]) => {
        const opt = required.has(k) ? "" : "?";
        const doc = v && v.description ? `    /** ${escapeJsdoc(String(v.description).replace(/\s+/g, " "))} */\n    ` : "    ";
        return `${doc}${k}${opt}: ${tsType(v)};`;
      });
      return `{\n${fields.join("\n")}\n}`;
    }
    default:
      return "unknown";
  }
}

/**
 * Build the TypeScript API block exposed to the model inside execute_code.
 * `tools` is a list of { name, description, inputSchema } records (the same
 * shape toolsAsJsonSchemaList() returns); `namespace` controls the binding
 * name (e.g. "chrome" → `declare const chrome: {...}`).
 */
export function generateTsApi(tools, namespace = "codemode") {
  let types = "";
  let api = "";
  for (const t of tools) {
    const typeName = pascal(t.name);
    const inputBody = tsType(t.inputSchema || { type: "object" });
    types += `\ntype ${typeName}Input = ${inputBody}`;
    types += `\ntype ${typeName}Output = unknown`;

    const descLine = t.description
      ? escapeJsdoc(String(t.description).replace(/\s+/g, " "))
      : t.name;
    api += `\n\t/**\n\t * ${descLine}\n\t */`;
    api += `\n\t${t.name}: (input: ${typeName}Input) => Promise<${typeName}Output>;`;
    api += "\n";
  }
  return `${types}\n\ndeclare const ${namespace}: {${api}}`.trim();
}
