// The official console / network capture (./official/cdp-capture.js), plugged into this
// extension's CDP sender. Repo glue: what the official class gets from the rest of its
// extension is a command sender, an event registration and re-enabling after a re-attach.

import { CdpCaptureBase } from "./official/cdp-capture.js";
import { host } from "./runtime.js";

class CdpCapture extends CdpCaptureBase {
  constructor() {
    super();
    this.initializeDebuggerEventListener();
  }

  sendCommand(tabId, method, params, timeoutMs) {
    return host.cdp(tabId, method, params, timeoutMs);
  }

  // The official attach ends with Page.enable: it is what makes Chrome report the page's
  // "Leave site?" dialog to the extension.
  async attachDebugger(tabId) {
    await host.ensureAttached(tabId);
    await host.cdp(tabId, "Page.enable");
  }

  registerDebuggerEventHandlers() {
    chrome.debugger.onEvent.addListener((source, method, params) =>
      this.handleDebuggerEvent(source, method, params),
    );
    chrome.debugger.onDetach.addListener((source, reason) =>
      this.handleDebuggerDetach(source, reason),
    );
  }

  // The official attach routine re-enables the domains a tab was tracking when it attaches
  // again (the user closing the debugger bar, a navigation to a protected page). Sent on
  // chrome.debugger directly because it runs inside the attach itself.
  async restoreTracking(tabId) {
    const send = (method, params) =>
      chrome.debugger.sendCommand({ tabId }, method, params).catch(() => {});
    if (CdpCaptureBase.consoleTrackingEnabled.has(tabId)) await send("Runtime.enable");
    if (CdpCaptureBase.networkTrackingEnabled.has(tabId))
      await send("Network.enable", { maxPostDataSize: 65536 });
  }

  // Tab ids are not reused within a browser session, but the sets would grow without bound.
  forgetTab(tabId) {
    this.clearConsoleMessages(tabId);
    this.clearNetworkRequests(tabId);
    CdpCaptureBase.consoleTrackingEnabled.delete(tabId);
    CdpCaptureBase.networkTrackingEnabled.delete(tabId);
  }
}

export const cdpCapture = new CdpCapture();
