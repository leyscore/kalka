/**
 * The window's tabs: Home and the open documents. `strip.ts` holds the row and what is in front,
 * `start.ts` where a new document goes, `close.ts` how one leaves, and `open/` how files, storage
 * documents and recovered work come in.
 */
export { closeTab, prepareForClose, prepareForReload } from './close'
export { openFileInNewTab } from './open/file'
export {
  discardRecoverySnapshot,
  keepRecoverySnapshot,
  listRecoverySnapshots,
  restoreRecoverySnapshot
} from './open/recovery'
export { openStorageDocumentInNewTab } from './open/storage'
export { createDocumentInCurrentTab } from './start'
export {
  activeTab,
  activeTabId,
  allTabs,
  createHomeTab,
  createTab,
  getActiveStore,
  getActiveTabId,
  getTabById,
  getTabForStore,
  getTabsSnapshot,
  leaveHome,
  showNewTab,
  switchTab,
  tabCount
} from './strip'
export type { Tab, TabKind, TabSummary } from './strip'
