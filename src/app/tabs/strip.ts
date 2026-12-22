import { isEqual } from 'es-toolkit'
import { computed, shallowRef } from 'vue'

import type { SceneGraph } from '@kalka/scene-graph'

import { setKalkaStore } from '@/app/browser-bridge'
import { setActiveEditorStore } from '@/app/editor/active-store'
import type { EditorPreparationProgress } from '@/app/editor/preparation/types'
import { createEditorStore, type EditorStore } from '@/app/editor/session'

export type TabKind = 'home' | 'document'

/** One entry of the window's row: Home, or a document with the editor session that holds it. */
export interface Tab {
  id: string
  kind: TabKind
  store: EditorStore
}

/** What the row, the window list and the exit check read of a tab. */
export interface TabSummary {
  id: string
  name: string
  isHome: boolean
  isActive: boolean
  isDirty: boolean
  isPreparing: boolean
  preparationProgress: EditorPreparationProgress | null
}

const strip = shallowRef<readonly Tab[]>([])
export const activeTabId = shallowRef('')

export const activeTab = computed(() => getTabById(activeTabId.value))

function summarize({ id, kind, store }: Tab): TabSummary {
  const { documentName, preparation } = store.state
  return {
    id,
    name: documentName,
    isHome: kind === 'home',
    isActive: id === activeTabId.value,
    isDirty: kind === 'document' && store.hasUnsavedChanges(),
    isPreparing: preparation !== null,
    preparationProgress: preparation?.progress ?? null
  }
}

/**
 * The row as it shows. A summary that reads the same keeps its object, and the row its array, so
 * an edit in one document wakes neither the other tabs nor whoever watches the row.
 */
export const allTabs = computed<readonly TabSummary[]>((shown) => {
  const next = strip.value.map((tab, index) => {
    const summary = summarize(tab)
    const last =
      shown?.[index]?.id === tab.id ? shown[index] : shown?.find(({ id }) => id === tab.id)
    return last && isEqual(last, summary) ? last : summary
  })
  const unchanged =
    shown?.length === next.length && next.every((summary, index) => summary === shown[index])
  return unchanged ? shown : next
})

export function getTabById(tabId: string): Tab | undefined {
  return strip.value.find(({ id }) => id === tabId)
}

export function getTabForStore(store: EditorStore): Tab | undefined {
  return strip.value.find((tab) => tab.store === store)
}

export function getTabsSnapshot(): Tab[] {
  return [...strip.value]
}

export function tabCount(): number {
  return strip.value.length
}

export function getActiveTabId(): string {
  return activeTabId.value
}

export function getActiveStore(): EditorStore {
  if (!activeTab.value) throw new Error('No active tab')
  return activeTab.value.store
}

/** Brings a tab to the front; what a drag was drawing on the canvas it hides goes away. */
export function showTab({ id, store }: Tab): void {
  const hidden = activeTab.value?.store
  hidden?.setSnapGuides([])
  hidden?.setLayoutInsertIndicator(null)
  hidden?.setDropTarget(null)
  activeTabId.value = id
  setActiveEditorStore(store)
  setKalkaStore(store)
}

/** Shows the tab. False when no tab carries that id, so callers can tell a no-op apart. */
export function switchTab(tabId: string): boolean {
  const tab = getTabById(tabId)
  if (tab) showTab(tab)
  return tab !== undefined
}

let lastTabNumber = 0

function addTab(kind: TabKind, store: EditorStore): Tab {
  lastTabNumber += 1
  const tab: Tab = { id: `tab-${lastTabNumber}`, kind, store }
  strip.value = [...strip.value, tab]
  showTab(tab)
  return tab
}

/** A new document tab at the end of the row, in front, on `store` or a session of its own. */
export function createTab(store?: EditorStore, initialGraph?: SceneGraph): Tab {
  return addTab('document', store ?? createEditorStore(initialGraph))
}

export function createHomeTab(): Tab {
  return addTab('home', createEditorStore())
}

/** The plus of the shortcuts and the Dashboard button: the one Home tab, opened if there is none. */
export function showNewTab(): void {
  const home = strip.value.find(({ kind }) => kind === 'home')
  if (home) showTab(home)
  else createHomeTab()
}

/** Turns Home into the document it starts, in its place in the row. Other tabs stay as they are. */
export function leaveHome(tabId: string): void {
  if (getTabById(tabId)?.kind !== 'home') return
  strip.value = strip.value.map((tab) => (tab.id === tabId ? { ...tab, kind: 'document' } : tab))
}

/**
 * Takes a tab out of the row. The tab after it comes forward when it was in front, or the one
 * before when it was the last; an emptied row goes back to Home.
 */
export function removeTab(tab: Tab): void {
  const place = strip.value.indexOf(tab)
  const wasInFront = tab.id === activeTabId.value
  strip.value = strip.value.filter((other) => other !== tab)
  if (strip.value.length === 0) createHomeTab()
  else if (wasInFront) showTab(strip.value[Math.min(place, strip.value.length - 1)])
}
