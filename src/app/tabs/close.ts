import { confirmAllDocuments } from '@/app/document/close/all'
import { confirmDocumentClose, type CloseResult } from '@/app/document/close/controller'
import { requestDocumentClose, requestDocumentsClose } from '@/app/document/close/prompt'
import { closeDocumentPreview } from '@/app/document/preview'

import { isKeptDraft, rememberClosedTab, reopenableDocument } from './closed'
import { stopFollowingFigCover } from './open/cover'
import {
  activeTabId,
  getTabById,
  getTabForStore,
  getTabsSnapshot,
  removeTab,
  showTab
} from './strip'
import type { Tab } from './strip'

/** What to do with a closing tab's changes: a draft recovery keeps closes without a question. */
async function settleChanges(
  { kind, store }: Tab,
  unsaved?: 'save' | 'discard'
): Promise<CloseResult | 'keep'> {
  if (unsaved) return confirmDocumentClose(store, () => Promise.resolve(unsaved))
  if (kind === 'document' && isKeptDraft(store)) return 'keep'
  return requestDocumentClose(store, store.state.documentName)
}

/**
 * Close a tab, asking whether to save unsaved changes. Pass `unsaved` to decide without
 * asking, as automation must: nobody may be there to answer. The last Home tab stays.
 */
export async function closeTab(tabId: string, unsaved?: 'save' | 'discard'): Promise<void> {
  const tab = getTabById(tabId)
  if (!tab || (tab.kind === 'home' && getTabsSnapshot().length === 1)) return
  const { store } = tab

  const outcome = await settleChanges(tab, unsaved)
  if (outcome === 'cancel') return
  await (outcome === 'discard' ? store.discardRecovery() : store.persistRecoveryNow())

  // While that was written, the tab may have closed another way, or a saved document been edited.
  if (getTabById(tabId) !== tab) return
  if (outcome === 'saved' && store.hasUnsavedChanges()) return

  const closed = tab.kind === 'document' ? reopenableDocument(store, outcome === 'discard') : null
  if (closed) rememberClosedTab(closed)
  stopFollowingFigCover(store)
  closeDocumentPreview(store)
  store.preparationController.dispose()
  store.dispose()
  removeTab(tab)
}

/** Every open document, asked about in turn; a review shows each one's tab as it asks. */
export function prepareForClose(): Promise<boolean> {
  const openDocuments = () =>
    getTabsSnapshot().flatMap(({ kind, store }) => (kind === 'document' ? [store] : []))
  return confirmAllDocuments(openDocuments, {
    confirm: requestDocumentClose,
    chooseMany: requestDocumentsClose,
    reveal(store) {
      const tab = getTabForStore(store)
      if (tab && tab.id !== activeTabId.value) showTab(tab)
    }
  })
}

/** Recovery holds every document before the page goes, so a reload brings each one back. */
export async function prepareForReload(): Promise<void> {
  await Promise.all(getTabsSnapshot().map(({ store }) => store.persistRecoveryNow()))
}
