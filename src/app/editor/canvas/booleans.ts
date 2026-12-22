import { onScopeDispose } from 'vue'

import type { EditorStore } from '@/app/editor/active-store'

/**
 * Loads CanvasKit once the document holds a boolean operation: the DOM scene draws one from the
 * outline Skia computes, and until it loads, from the geometry the file saved. A document
 * without booleans never loads it for drawing.
 */
export function useBooleanOperationsCanvasKit(store: EditorStore): void {
  const load = () => void store.loadCanvasKit()
  const loadIfNeeded = () => {
    if (store.graph.nodesOfType('BOOLEAN_OPERATION').length > 0) load()
  }
  loadIfNeeded()
  const stops = [
    store.onEditorEvent('graph:replaced', loadIfNeeded),
    store.onEditorEvent('nodes:loaded', (ids) => {
      if (store.graph.idsOfType(ids, 'BOOLEAN_OPERATION').length > 0) load()
    }),
    store.onEditorEvent('node:created', (node) => {
      if (node.type === 'BOOLEAN_OPERATION') load()
    })
  ]
  onScopeDispose(() => {
    for (const stop of stops) stop()
  })
}
