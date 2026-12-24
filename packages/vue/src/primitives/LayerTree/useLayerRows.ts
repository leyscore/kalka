import { computed, reactive, ref, shallowRef } from 'vue'

import type { Editor } from '@kalka/core/editor'
import type { SceneNode } from '@kalka/scene-graph'

import { useEditorEvent } from '#vue/editor/events/use'
import { ancestorIds } from '#vue/primitives/LayerTree/ancestors'
import {
  createLayerTreeIndex,
  patchLayerNode,
  visibleLayerRows
} from '#vue/primitives/LayerTree/model'
import { OpenLayers } from '#vue/primitives/LayerTree/open'
import type { LayerNode, LayerTreeRows } from '#vue/primitives/LayerTree/types'

/** Moves the layer, or takes it in or out of the tree. */
const PLACE_FIELDS: readonly (keyof SceneNode)[] = ['childIds', 'parentId', 'internalOnly']
/** Shows in the layer's own row; plugin data tells icons, and references tell slots. */
const LOOK_FIELDS: readonly (keyof SceneNode)[] = [
  'name',
  'type',
  'layoutMode',
  'visible',
  'locked',
  'pluginData',
  'componentPropertyReferences'
]

const touches = (changes: Partial<SceneNode>, fields: readonly (keyof SceneNode)[]) =>
  fields.some((field) => field in changes)

/** The rows of the current page, kept up with the document, and which of them are open. */
export function useLayerRows(editor: Editor) {
  // Shallow, as a page can hold a hundred thousand layers: only the rows on screen are reactive.
  const items = shallowRef<LayerNode[]>([])
  const open = shallowRef(new OpenLayers())
  const expanded = computed<string[]>({
    get: () => open.value,
    set: (ids) => {
      open.value = new OpenLayers(ids)
    }
  })
  const treeVersion = ref(0)
  const visibleRows = computed(() => visibleLayerRows(items.value, new Set(expanded.value)))

  const indexPage = () => createLayerTreeIndex(editor.graph, editor.state.currentPageId)
  let index = indexPage()
  let listingDue = false

  /** Lists again the top-level layers that were touched; the others keep their rows. */
  function list() {
    listingDue = false
    items.value = index.items()
    expanded.value = expanded.value.filter((id) => index.holds(id))
    treeVersion.value++
  }

  /** Starts over, for another page or another document. */
  function reset() {
    index = indexPage()
    list()
  }

  /** Lists once however many layers an edit moves, right after it. */
  function touch(...ids: (string | null | undefined)[]) {
    for (const id of ids) index.touch(id)
    if (listingDue) return
    listingDue = true
    queueMicrotask(() => {
      if (listingDue) list()
    })
  }

  function update(id: string, changes: Partial<SceneNode>) {
    if (touches(changes, PLACE_FIELDS)) {
      index.touch(id)
      list()
      return
    }
    if (!touches(changes, LOOK_FIELDS)) return
    const row = index.byId.get(id)
    const layer = editor.graph.getNode(id)
    // Through the reactive row, the one that is on screen: a rename then shows at once rather
    // than when something else draws the row again.
    if (row && layer) patchLayerNode(reactive(row), layer)
  }

  function expand(...ids: string[]) {
    if (ids.some((id) => !open.value.includes(id))) expanded.value = [...open.value, ...ids]
  }

  function toggle(id: string) {
    if (expanded.value.includes(id)) expanded.value = expanded.value.filter((other) => other !== id)
    else expand(id)
  }

  /** Opens what is around these layers, so their rows show. */
  function reveal(ids: readonly string[]) {
    expand(...ids.flatMap((id) => [...ancestorIds(editor, id)]))
  }

  list()
  useEditorEvent('graph:replaced', reset)
  useEditorEvent('page:changed', reset)
  useEditorEvent('node:created', (layer) => touch(layer.parentId))
  useEditorEvent('nodes:loaded', (_ids, parentIds) => touch(...parentIds))
  useEditorEvent('node:deleted', (_id, parentId) => touch(parentId))
  useEditorEvent('node:reparented', (id, from, to) => touch(id, from, to))
  useEditorEvent('node:reordered', (id, to, _position, from) => touch(id, to, from))
  useEditorEvent('node:updated', update)
  // As in Figma, this closes what is around the selected layers too.
  useEditorEvent('layers:collapse-requested', () => {
    expanded.value = []
  })

  const rows: LayerTreeRows = { items, expanded, visibleRows, treeVersion }
  return { ...rows, expand, toggle, reveal }
}
