import type { EditorStore } from '@/app/editor/session'

import { closeTab } from './close'
import { activeTab, createTab, getTabById, getTabsSnapshot, leaveHome, type Tab } from './strip'

/** A blank document nobody has touched yet: the web editor's first tab, before any edit. */
function isUntouchedBlank({ kind, store }: Tab): boolean {
  if (kind !== 'document' || store.state.documentName !== 'Untitled') return false
  return !store.undo.canUndo && !store.hasUnsavedChanges()
}

/**
 * Starting a document from Home leaves no empty "Untitled" tab behind: the blank document the
 * web editor opened on is closed once something else takes its place.
 */
export function createDocumentInCurrentTab(): Tab {
  const home = activeTab.value
  if (home?.kind !== 'home') return createTab()
  const blanks = getTabsSnapshot().filter(isUntouchedBlank)
  leaveHome(home.id)
  for (const { id } of blanks) void closeTab(id, 'discard')
  return getTabById(home.id) ?? home
}

/** The session a file opens in, and whether a tab was added for it. */
export interface OpeningSession {
  store: EditorStore
  created: boolean
}

/** Home and an untouched blank document give their tab to a file being opened. */
export function sessionToOpenIn(): OpeningSession {
  const current = activeTab.value
  if (current && (current.kind === 'home' || isUntouchedBlank(current))) {
    leaveHome(current.id)
    return { store: current.store, created: false }
  }
  return { store: createTab().store, created: true }
}
