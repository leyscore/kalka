import type * as Y from 'yjs'

import {
  bindCollabGraphEvents as bindGraphEvents,
  createYjsGraphSync as createGraphSync,
  registerYjsObservers as registerObservers,
  type LocalEdit,
  type NodeEventSource,
  type YImages,
  type YNodes
} from '@kalka/core/collab'

import type { EditorStore } from '@/app/editor/active-store'

/** The editor's node events, which the collab session syncs from. */
function editorNodeEvents(store: EditorStore): NodeEventSource {
  return (handlers) => {
    const unbinds = [
      store.onEditorEvent('node:updated', handlers.updated),
      store.onEditorEvent('node:created', handlers.created),
      store.onEditorEvent('node:reparented', handlers.reparented),
      store.onEditorEvent('node:reordered', handlers.reordered),
      store.onEditorEvent('node:deleted', handlers.deleted)
    ]
    return () => {
      for (const unbind of unbinds) unbind()
    }
  }
}

/**
 * Collects the editor's edits and syncs each one once, after it, in one Yjs transaction
 * (`bindCollabGraphEvents` in `@kalka/core/collab`).
 */
export function bindCollabGraphEvents(options: {
  store: EditorStore
  getYdoc: () => Y.Doc | null
  getYnodes: () => YNodes | null
  getSuppressGraphSync: () => boolean
  syncLocalEdit: (edit: LocalEdit) => void
}) {
  const { store, ...rest } = options
  return bindGraphEvents({ ...rest, onNodeEvents: editorNodeEvents(store) })
}

/** Applies peers' layers and images to the editor's graph, and redraws the canvas. */
export function registerYjsObservers(options: {
  store: EditorStore
  ynodes: YNodes
  yimages: YImages
  getSuppressYjsEvents: () => boolean
  setSuppressGraphSync: (value: boolean) => void
  applyYjsToGraph: (events: Y.YEvent<Y.Map<unknown>>[]) => void
}): () => void {
  const { store, ...rest } = options
  return registerObservers({
    ...rest,
    getGraph: () => store.graph,
    onRemoteChange: () => store.requestRender()
  })
}

function logCollabSyncError(context: string, error: unknown) {
  console.error(`[Collab] ${context}:`, error)
}

/**
 * The editor's graph kept in step with a room's Y.Doc. After peers' layers arrive, a page the
 * editor shows that no longer exists gives way to the first one.
 */
export function createYjsGraphSync(options: {
  getStore: () => EditorStore
  getYdoc: () => Y.Doc | null
  getYnodes: () => YNodes | null
  getYimages: () => YImages | null
  setSuppressYjsEvents: (value: boolean) => void
}) {
  const { getStore, ...rest } = options
  let pendingPageSwitch: { store: EditorStore; pageId: string } | undefined

  function ensureCurrentPageExists() {
    const store = getStore()
    const pages = store.graph.getPages()
    if (pages.some((page) => page.id === store.state.currentPageId)) return
    if (pages.length === 0) return
    const pageId = pages[0].id
    if (pendingPageSwitch?.store === store && pendingPageSwitch.pageId === pageId) return
    const pending = { store, pageId }
    pendingPageSwitch = pending
    void store
      .switchPage(pageId)
      .catch((error: unknown) => {
        if (error instanceof Error && error.name === 'AbortError') return
        logCollabSyncError('Failed to switch to a synced page', error)
      })
      .finally(() => {
        if (pendingPageSwitch === pending) pendingPageSwitch = undefined
      })
  }

  return createGraphSync({
    ...rest,
    getGraph: () => getStore().graph,
    onRemoteApplied: ensureCurrentPageExists
  })
}
