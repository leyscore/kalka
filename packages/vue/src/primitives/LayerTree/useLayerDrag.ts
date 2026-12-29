import {
  attachInstruction,
  extractInstruction,
  type Instruction
} from '@atlaskit/pragmatic-drag-and-drop-hitbox/tree-item'
import { combine } from '@atlaskit/pragmatic-drag-and-drop/combine'
import {
  draggable,
  dropTargetForElements,
  monitorForElements
} from '@atlaskit/pragmatic-drag-and-drop/element/adapter'
import { tryOnScopeDispose } from '@vueuse/core'
import { ref, shallowRef, watchEffect } from 'vue'

import type { Editor } from '@kalka/core/editor'

import type {
  LayerDragInstruction,
  LayerTreeContext,
  LayerTreeDrag
} from '#vue/primitives/LayerTree/types'

type DropPlace = Extract<Instruction, LayerDragInstruction>

/** Where the drop would go; nothing when the row does not take the layer there. */
function dropPlace(data: Record<string | symbol, unknown>): DropPlace | null {
  const place = extractInstruction(data)
  if (!place || place.type === 'instruction-blocked' || place.type === 'reparent') return null
  return place
}

/** The layers a drag moves; none for a drag that is not of a layer's row. */
function movingIn({ moving }: Record<string | symbol, unknown>): string[] {
  return Array.isArray(moving) ? moving.filter((id) => typeof id === 'string') : []
}

/** Hears of the layer that took another one in, whose row may be closed. */
type NestListener = (parentId: string) => void

/**
 * Reorders layers by dragging their rows, a selected one with the whole selection. Each level is
 * set in by `indentPerLevel` pixels.
 */
export function useLayerDrag(editor: Editor, indentPerLevel = 16, onNest?: NestListener) {
  const draggingId: LayerTreeDrag['draggingId'] = ref(null)
  const movingIds: LayerTreeDrag['movingIds'] = shallowRef(new Set())
  const instructionTargetId: LayerTreeDrag['instructionTargetId'] = ref(null)
  const instruction: LayerTreeDrag['instruction'] = ref(null)

  function aimAt(id: string | null, place: LayerDragInstruction | null) {
    instruction.value = place
    instructionTargetId.value = place && id
  }

  /** The layers that a drag of this row moves. */
  function movedWith(id: string): string[] {
    const { selectedIds } = editor.state
    return selectedIds.has(id) ? editor.layersToMove(selectedIds) : [id]
  }

  /**
   * The places a row refuses the layers that move; inside an instance only slots take layers.
   * Their own rows and those inside them take nothing, rather than leave the drop to the row the
   * pointer was over before.
   */
  function blockedPlaces(id: string, moving: readonly string[]): Instruction['type'][] {
    const isMoving = moving.some((layer) => editor.graph.isDescendant(id, layer))
    const takesAll = (parentId: string) =>
      !isMoving && moving.every((layer) => editor.letsMove(parentId, layer))
    const children = editor.graph.isContainer(id) && takesAll(id)
    const siblings = takesAll(parentOf(id))
    const blocked: Instruction['type'][] = ['reparent']
    if (!children) blocked.push('make-child')
    if (!siblings) blocked.push('reorder-above', 'reorder-below')
    return blocked
  }

  const parentOf = (id: string) => editor.graph.getNode(id)?.parentId ?? editor.state.currentPageId

  const setupItem: LayerTreeContext['setupDrag'] = (el, item) => {
    watchEffect((onCleanup) => {
      const element = el.value
      if (!element) return
      const { id, level, hasChildren } = item()
      const place = {
        currentLevel: level,
        indentPerLevel,
        mode: hasChildren ? ('expanded' as const) : ('standard' as const)
      }
      const row = draggable({
        element,
        canDrag: () => movedWith(id).every((layer) => editor.letsMove(parentOf(layer), layer)),
        getInitialData: () => ({ moving: movedWith(id) }),
        onDragStart: ({ source }) => {
          draggingId.value = id
          movingIds.value = new Set(movingIn(source.data))
        }
      })
      const target = dropTargetForElements({
        element,
        canDrop: ({ source }) => movingIn(source.data).length > 0,
        getData: ({ input, source }) => {
          const block = blockedPlaces(id, movingIn(source.data))
          return attachInstruction({ id }, { ...place, block, element, input })
        },
        getIsSticky: () => true,
        onDrag: ({ self }) => aimAt(id, dropPlace(self.data)),
        onDragLeave: () => aimAt(null, null)
      })
      onCleanup(combine(row, target))
    })
  }

  function move(ids: readonly string[], targetId: string, { type }: LayerDragInstruction) {
    const { graph } = editor
    const target = graph.getNode(targetId)
    if (!target) return
    const parentId = parentOf(targetId)
    const parent = graph.getNode(parentId)
    if (!parent) return
    if (type === 'make-child') {
      if (!graph.isContainer(targetId)) return
      editor.reorderChildrenWithUndo(ids, targetId, target.childIds.length)
      onNest?.(targetId)
      return
    }
    // Rows go front to back and children back to front: above a row is after it in its parent.
    const position = parent.childIds.indexOf(targetId)
    editor.reorderChildrenWithUndo(
      ids,
      parentId,
      type === 'reorder-above' ? position + 1 : position
    )
  }

  // Hears of every drop, also when the row that was dragged has scrolled out and is gone.
  const stopMonitor = monitorForElements({
    onDrop({ source, location }) {
      draggingId.value = null
      movingIds.value = new Set()
      aimAt(null, null)
      const target = location.current.dropTargets.at(0)
      const place = target && dropPlace(target.data)
      const targetId = target?.data.id
      if (place && typeof targetId === 'string') move(movingIn(source.data), targetId, place)
    }
  })
  tryOnScopeDispose(stopMonitor)

  return { draggingId, movingIds, instruction, instructionTargetId, setupItem }
}
