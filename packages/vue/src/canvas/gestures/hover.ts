import type { Ref } from 'vue'

import type { Editor } from '@kalka/core/editor'

import { updatePenHover } from '#vue/canvas/pen/input'
import { updateShapeBuilderHover } from '#vue/canvas/shape-builder/input'
import { textOnPathCursor } from '#vue/canvas/text-on-path/input'
import { updateVariableWidthHover } from '#vue/canvas/variable-width/input'
import { updateNodeEditHover } from '#vue/canvas/vector-input/input'
import { resolveAutoLayoutHover } from '#vue/shared/input/auto-layout-hover'
import type { PointerCoords } from '#vue/shared/input/geometry'
import { updateHoverCursor, type CanvasPress, type HitTestFns } from '#vue/shared/input/select'
import { autoLayoutValueCursor } from '#vue/shared/input/spacing-drag'

type HeldKey = 'alt' | 'meta' | 'control'

/** The keys that change what hovering shows, by the code of either one on the keyboard. */
const HELD_KEYS: Partial<Record<string, HeldKey>> = {
  AltLeft: 'alt',
  AltRight: 'alt',
  MetaLeft: 'meta',
  MetaRight: 'meta',
  ControlLeft: 'control',
  ControlRight: 'control'
}

interface HoverOptions {
  editor: Editor
  hitFns: HitTestFns
  cursor: Ref<string | null>
  /** The cursor over a ruler or a guide, which it lights. */
  guideCursor: (sx: number, sy: number) => string | null
  /** The cursor over what the Link screens tool takes, which it shows. */
  arrowCursor: (at: CanvasPress) => string | null
  isEnabled: () => boolean
  isDragging: () => boolean
}

/**
 * What the canvas shows between drags: the layer, handle or value under the pointer, and its
 * distances from the selection while Alt is held, as in Figma. Cmd or Ctrl reaches the deepest
 * layer, the one a click would select then.
 */
export function createCanvasHover(options: HoverOptions) {
  const { editor, hitFns, cursor, isDragging } = options
  const held = new Set<HeldKey>()
  let pointer: Pick<PointerCoords, 'cx' | 'cy'> | null = null
  let isInside = false

  function canMeasure(): boolean {
    const { activeTool, selectedIds, editingTextId, nodeEditState, penState } = editor.state
    const isEditing = editingTextId || nodeEditState || penState
    return (
      isInside && !isDragging() && activeTool === 'SELECT' && selectedIds.size > 0 && !isEditing
    )
  }

  /** Reads again what is under the pointer, after a drag or when a key goes down or up. */
  function refresh() {
    const deep = held.has('meta') || held.has('control')
    const measures = held.has('alt') && canMeasure()
    editor.setMeasurementMode(measures ? (deep ? 'deep' : 'shallow') : 'off')
    if (!pointer || !isInside || isDragging() || editor.state.activeTool !== 'SELECT') return
    const { cx, cy } = pointer
    const handle = updateHoverCursor(cx, cy, editor, hitFns, deep)
    cursor.value = handle
    editor.setAutoLayoutHover(measures || handle ? null : resolveAutoLayoutHover(cx, cy, editor))
  }

  function hoverSelection({ cx, cy, sx, sy, event }: CanvasPress) {
    const { measurementMode } = editor.state
    const deep = measurementMode === 'deep' || event.metaKey || event.ctrlKey
    const handle = options.guideCursor(sx, sy) ?? updateHoverCursor(cx, cy, editor, hitFns, deep)
    // Under a handle, a press takes that rather than the padding it is drawn over.
    const showsValues = !handle && measurementMode === 'off'
    const layout = showsValues ? resolveAutoLayoutHover(cx, cy, editor) : null
    cursor.value = handle ?? autoLayoutValueCursor(layout, editor)
    editor.setAutoLayoutHover(layout)
  }

  /** Takes the light off every handle drawn on the canvas. */
  function clearHandles() {
    editor.setHoveredNode(null)
    editor.setHoveredGuide(null)
    editor.setCornerRadiusHandle(null)
    editor.setSmartSelectionHandle(null)
    const { gradientEdit, blurEdit } = editor.state
    if (gradientEdit && gradientEdit.handle !== null)
      editor.setGradientEdit({ ...gradientEdit, handle: null })
    if (blurEdit && blurEdit.handle !== null) editor.setBlurEdit({ ...blurEdit, handle: null })
  }

  function leave() {
    isInside = false
    if (!options.isEnabled()) return
    editor.setMeasurementMode('off')
    if (!isDragging()) clearHandles()
  }

  return {
    refresh,
    /** Keeps where the pointer is, during drags too. */
    track({ cx, cy }: CanvasPress) {
      isInside = true
      pointer = { cx, cy }
    },
    /** Shows what is under the pointer, for the tool in use. */
    show(at: CanvasPress) {
      const { cx, cy, event } = at
      updatePenHover(cx, cy, editor)
      updateShapeBuilderHover(cx, cy, event.altKey, editor)
      if (editor.state.activeTool === 'VARIABLE_WIDTH') updateVariableWidthHover(cx, cy, editor)
      cursor.value = textOnPathCursor(cx, cy, editor, hitFns, cursor.value)
      updateNodeEditHover(editor, cx, cy)
      if (editor.state.activeTool === 'SELECT') hoverSelection(at)
      if (editor.state.activeTool === 'CONNECT') cursor.value = options.arrowCursor(at)
    },
    leave,
    setKey(code: string, isDown: boolean) {
      const key = HELD_KEYS[code]
      if (!key || !options.isEnabled()) return
      if (isDown) held.add(key)
      else held.delete(key)
      refresh()
    },
    /** Forgets the keys held, whose release the window may not see. */
    reset() {
      held.clear()
      editor.setMeasurementMode('off')
    },
    /** Starts over, as when another pane takes the pointer. */
    forgetPointer() {
      isInside = false
    }
  }
}
