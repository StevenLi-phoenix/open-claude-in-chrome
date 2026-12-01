// The official tab-id resolution (./official/tab-manager.js) over this extension's single
// MCP tab group. Repo glue: the official class keeps one group per session; here there is
// one shared group, so "same group" means "both tabs are in the MCP group".

import { TabManagerBase } from "./official/tab-manager.js";
import { host } from "./runtime.js";

class TabManager extends TabManagerBase {
  async isTabInSameGroup(contextTabId, tabId) {
    if (!(await host.isInGroup(tabId))) return false;
    return contextTabId === tabId || (await host.isInGroup(contextTabId));
  }

  async getValidTabIds(tabId) {
    try {
      const ids = await host.groupTabIds();
      return ids.length > 0 ? ids : [tabId];
    } catch {
      return [tabId];
    }
  }
}

export const tabManager = new TabManager();
