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

  async initialize() {}

  // The official class returns the group's tabs, creating a window and group on request.
  // The group itself is owned by background.js (ensureTabGroup), which creates it focused:false
  // so it never steals the operator's focus; the official window opens focused.
  async getOrCreateMcpTabContext({ createIfEmpty = false } = {}) {
    await host.ensureTabGroup(createIfEmpty);
    const tabGroupId = host.getTabGroupId();
    if (tabGroupId === null) return undefined;
    const tabs = (await chrome.tabs.query({ groupId: tabGroupId }))
      .filter((tab) => tab.id !== undefined)
      .map((tab) => ({ id: tab.id, title: tab.title || "", url: tab.url || "" }));
    if (tabs.length === 0) return undefined;
    return { currentTabId: tabs[0].id, availableTabs: tabs, tabCount: tabs.length, tabGroupId };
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
