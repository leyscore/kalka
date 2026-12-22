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
import { ref, watchEffect } from 'vue'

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

/** Hears of the layer that took another one in, whose row may be closed. */
type NestListener = (parentId: string) => void

/** Reorders layers by dragging their rows, each level set in by `indentPerLevel` pixels. */
export function useLayerDrag(editor: Editor, indentPerLevel = 16, onNest?: NestListener) {
  const draggingId: LayerTreeDrag['draggingId'] = ref(null)
  const instructionTargetId: LayerTreeDrag['instructionTargetId'] = ref(null)
  const instruction: LayerTreeDrag['instruction'] = ref(null)

  function aimAt(id: string | null, place: LayerDragInstruction | null) {
    instruction.value = place
    instructionTargetId.value = place && id
  }

  /** Whether a layer can go into a parent, or come out of the one it is in. */
  const takes = (parentId: string, layer: string) =>
    editor.acceptsChildren(parentId, [layer]) &&
    editor.acceptingParent(parentId, [layer]) === parentId

  /** The places a row refuses the layer `dragged`; inside an instance only slots take layers. */
  function blockedPlaces(id: string, dragged: string): Instruction['type'][] {
    const children = editor.graph.isContainer(id) && takes(id, dragged)
    const siblings = takes(parentOf(id), dragged)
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
      const movable = takes(parentOf(id), id)
      const place = {
        currentLevel: level,
        indentPerLevel,
        mode: hasChildren ? ('expanded' as const) : ('standard' as const)
      }
      const row = draggable({
        element,
        canDrag: () => movable,
        getInitialData: () => ({ id }),
        onDragStart: () => {
          draggingId.value = id
        }
      })
      const target = dropTargetForElements({
        element,
        canDrop: ({ source }) => source.data.id !== id,
        getData: ({ input, source }) => {
          const block = blockedPlaces(id, String(source.data.id))
          return attachInstruction({ id }, { ...place, block, element, input })
        },
        getIsSticky: () => true,
        onDrag: ({ self }) => aimAt(id, dropPlace(self.data)),
        onDragLeave: () => aimAt(null, null)
      })
      onCleanup(combine(row, target))
    })
  }

  function move(id: string, targetId: string, { type }: LayerDragInstruction) {
    const { graph } = editor
    const target = graph.getNode(targetId)
    if (!target || graph.isDescendant(targetId, id)) return
    const parentId = parentOf(targetId)
    const parent = graph.getNode(parentId)
    if (!parent) return
    if (type === 'make-child') {
      if (!graph.isContainer(targetId)) return
      editor.reorderChildWithUndo(id, targetId, target.childIds.length)
      onNest?.(targetId)
      return
    }
    // Rows go front to back and children back to front: above a row is after it in its parent.
    const position = parent.childIds.indexOf(targetId)
    editor.reorderChildWithUndo(id, parentId, type === 'reorder-above' ? position + 1 : position)
  }

  // Hears of every drop, also when the row that was dragged has scrolled out and is gone.
  const stopMonitor = monitorForElements({
    onDrop({ source, location }) {
      draggingId.value = null
      aimAt(null, null)
      const target = location.current.dropTargets.at(0)
      const place = target && dropPlace(target.data)
      const id = source.data.id
      const targetId = target?.data.id
      if (place && typeof id === 'string' && typeof targetId === 'string') {
        move(id, targetId, place)
      }
    }
  })
  tryOnScopeDispose(stopMonitor)

  return { draggingId, instruction, instructionTargetId, setupItem }
}
