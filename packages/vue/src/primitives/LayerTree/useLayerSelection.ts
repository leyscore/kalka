import { nextTick } from 'vue'

import type { Editor } from '@kalka/core/editor'

import { useEditorEvent } from '#vue/editor/events/use'
import { ancestorIds } from '#vue/primitives/LayerTree/ancestors'
import { layerSelectionForTarget } from '#vue/primitives/LayerTree/model'
import type {
  LayerRow,
  LayerSelectionMode,
  LayerTreeVirtualizer
} from '#vue/primitives/LayerTree/types'

interface LayerSelectionRows {
  /** The rows in the open part of the tree. */
  rows: () => readonly LayerRow[]
  /** Opens what is around these layers. */
  reveal: (ids: readonly string[]) => void
}

/** Selects layers from their rows, and shows the row of what is selected elsewhere. */
export function useLayerSelection(editor: Editor, { rows, reveal }: LayerSelectionRows) {
  const elements = new Map<string, HTMLElement>()
  let virtualizer: LayerTreeVirtualizer | undefined
  /** The row a range starts from. */
  let anchorId: string | null = null
  /** True while the tree itself changes the selection. */
  let selecting = false

  const rowIds = () => rows().map((row) => row.node.id)

  function scrollTo(id: string) {
    void nextTick(() => {
      const position = rowIds().indexOf(id)
      if (virtualizer && position !== -1) virtualizer.scrollToIndex(position, { align: 'auto' })
      else elements.get(id)?.scrollIntoView({ block: 'nearest' })
    })
  }

  /** Enters the container around the layer, so the next click on the canvas picks beside it. */
  function enterContainerOf(id: string) {
    if (!editor.graph.getNode(id)) return
    for (const parentId of ancestorIds(editor, id)) {
      if (editor.graph.isContainer(parentId)) return editor.enterContainer(parentId)
    }
    editor.state.enteredContainerId = null
  }

  /** The row clicked last while it is selected, else the layer selected last, on the canvas too. */
  function rangeStart(): string | null {
    const selected = editor.state.selectedIds
    if (anchorId && selected.has(anchorId)) return anchorId
    return [...selected].at(-1) ?? null
  }

  function select(id: string, mode: LayerSelectionMode) {
    const { additive, range } = mode
    const next = layerSelectionForTarget(id, mode, {
      rows: rowIds(),
      selected: editor.state.selectedIds,
      anchor: rangeStart()
    })
    if (!range) anchorId = id
    selecting = true
    try {
      // One more layer is left to the editor, which drops the selected layers around and in it.
      if (additive && !range) editor.select([id], true)
      else editor.select([...next])
    } finally {
      selecting = false
    }
    if (!additive && !range) enterContainerOf(id)
    scrollTo(id)
  }

  useEditorEvent('selection:changed', (ids) => {
    reveal(ids)
    if (selecting) return
    const listed = new Set(rowIds())
    anchorId = ids.find((id) => listed.has(id)) ?? null
    if (anchorId) scrollTo(anchorId)
  })

  return {
    select,
    setVirtualizer(next: LayerTreeVirtualizer) {
      virtualizer = next
    },
    setRowRef(id: string, element: HTMLElement | null) {
      if (element) elements.set(id, element)
      else elements.delete(id)
    }
  }
}
