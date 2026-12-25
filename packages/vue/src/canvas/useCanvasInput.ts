import { useEventListener } from '@vueuse/core'
import { onScopeDispose, ref, type Ref } from 'vue'

import type { Editor } from '@kalka/core/editor'
import type { CommentMeasurement, SceneNode } from '@kalka/scene-graph'

import { createAutoLayoutValueEdit } from '#vue/canvas/auto-layout/value-edit'
import { createCanvasHover } from '#vue/canvas/gestures/hover'
import { pressTool } from '#vue/canvas/gestures/press'
import { createGestureSession } from '#vue/canvas/gestures/session'
import { createGestures } from '#vue/canvas/gestures/table'
import { createGuideInput } from '#vue/canvas/guides/input'
import { createCanvasLabelEdit } from '#vue/canvas/labels/edit'
import { createMeasurementPin } from '#vue/canvas/measurement/pin'
import { useWebKitPinch } from '#vue/canvas/navigation/pinch'
import { useTouchNavigation } from '#vue/canvas/navigation/touch'
import { useWheelNavigation } from '#vue/canvas/navigation/wheel'
import { createLinkPan, startPrototypeDrag } from '#vue/canvas/prototype-link'
import { createScreenArrowInput } from '#vue/canvas/screen-arrows/input'
import { bindShapeBuilder } from '#vue/canvas/shape-builder/input'
import { createTextEditInput } from '#vue/canvas/text-edit/input'
import { bindVariableWidth } from '#vue/canvas/variable-width/input'
import { toggleNodeEditVertexAt } from '#vue/canvas/vector-input/input'
import {
  canvasToLocalPoint,
  getPointerCoords,
  hitTestInEditorScope,
  isInsideEditorContainerBounds
} from '#vue/shared/input/geometry'
import { createClickSeries } from '#vue/shared/input/press'
import type { CanvasPress, HitTestFns } from '#vue/shared/input/select'

type LayerAt = (cx: number, cy: number) => SceneNode | null

/**
 * Turns the pointer and the keys held into what an Kalka canvas does: selecting, moving, resizing
 * and rotating layers, drawing, editing text and paths, guides, and panning and zooming. It is
 * meant for the editor shell that owns the canvas; `drag` is the drag going on, if any.
 */
export function useCanvasInput(
  canvasRef: Ref<HTMLCanvasElement | null>,
  editor: Editor,
  hitTestSectionTitle: LayerAt,
  hitTestComponentLabel: LayerAt,
  hitTestFrameTitle: LayerAt,
  onCursorMove?: (cx: number, cy: number) => void,
  onActivate?: () => void,
  isEnabled: () => boolean = () => true,
  /** Keeps a measurement Alt-clicked on the canvas; true when it was pinned. */
  onPinMeasurement?: (from: string, measurement: CommentMeasurement) => boolean,
  /** Whether this canvas draws its rulers now, so its edges start guides only when it does. */
  rulersShown?: () => boolean
) {
  const cursorOverride = ref<string | null>(null)
  const spaceHeld = ref(false)
  const hitFns: HitTestFns = {
    hitTestInScope: (cx, cy, deep) => hitTestInEditorScope(cx, cy, deep, editor),
    isInsideContainerBounds: (cx, cy, id) => isInsideEditorContainerBounds(cx, cy, id, editor),
    hitTestSectionTitle,
    hitTestComponentLabel,
    hitTestFrameTitle
  }

  function pressAt(event: MouseEvent): CanvasPress {
    return { event, ...getPointerCoords(event, canvasRef.value, editor) }
  }

  const session = createGestureSession(editor, () => gestures)
  const { drag, start: setDrag } = session
  const guides = createGuideInput({
    canvasRef,
    editor,
    canvasToLocal: (cx, cy, scopeId) => canvasToLocalPoint(cx, cy, scopeId, editor),
    setDrag,
    setCursor: (cursor) => {
      cursorOverride.value = cursor
    },
    rulersShown
  })
  const linkPan = createLinkPan(editor, canvasRef)
  const arrows = createScreenArrowInput({ editor, hitFns, setDrag })
  const gestures = createGestures({ editor, guides, linkPan, arrows, spaceHeld })
  const hover = createCanvasHover({
    editor,
    hitFns,
    cursor: cursorOverride,
    guideCursor: guides.updateHover,
    arrowCursor: arrows.hover,
    isEnabled,
    isDragging: () => drag.value !== null
  })

  const labelEdit = createCanvasLabelEdit(editor)
  const valueEdit = createAutoLayoutValueEdit(editor)
  const measurementPin = onPinMeasurement
    ? createMeasurementPin(editor, pressAt, onPinMeasurement)
    : null
  const clicks = createClickSeries()
  /** What was selected before the first of the clicks that follow each other. */
  let selectedBefore: ReadonlySet<string> = new Set()
  const { pressEditedText, openAt } = createTextEditInput({
    editor,
    hitFns,
    setDrag,
    renameLabel: labelEdit.start,
    clickCount: clicks.count,
    wasSelectedBefore: (id) => selectedBefore.has(id)
  })

  function focusCanvas() {
    if (!editor.state.editingTextId) canvasRef.value?.focus()
  }

  /** Picks up what is drawn over the layers whichever tool is on: links, overlays and guides. */
  function pressOverlay(press: CanvasPress): boolean {
    const { sx, sy, cx, cy, event } = press
    return (
      startPrototypeDrag(editor, { sx, sy, cx, cy }, setDrag) ||
      guides.tryStartExisting(sx, sy, event.altKey) ||
      guides.tryStartFromRuler(sx, sy, cx, cy) ||
      arrows.press(press)
    )
  }

  function startPress(event: MouseEvent) {
    editor.setMeasurementMode('off')
    if (valueEdit.edit.value) valueEdit.commit(valueEdit.edit.value.value)
    focusCanvas()
    editor.setHoveredNode(null)
    const press = pressAt(event)
    if (event.button === 0 && pressOverlay(press)) {
      event.preventDefault()
      return
    }
    editor.setSelectedGuide(null)
    const selected = new Set(editor.state.selectedIds)
    if (clicks.add(press.sx, press.sy) === 1) selectedBefore = selected
    pressTool(press, { editor, hitFns, setDrag, pressEditedText, arrows, cursor: cursorOverride })
  }

  function onPress(event: MouseEvent) {
    onActivate?.()
    if (!isEnabled()) return
    const { play, activeTool } = editor.state
    // While previewing, a left press on the empty canvas does nothing: only islands react.
    const isPreviewed = play && event.button === 0 && activeTool !== 'HAND'
    if (isPreviewed || measurementPin?.press(event)) event.preventDefault()
    // A right-click only opens the menu, which picks what it acts on: tools take the left button.
    else if (event.button === 2) focusCanvas()
    else startPress(event)
  }

  function onMove(event: MouseEvent) {
    if (!isEnabled()) return
    const at = pressAt(event)
    hover.track(at)
    onCursorMove?.(at.cx, at.cy)
    if (editor.state.play && !drag.value) return
    const held = measurementPin?.move(event)
    if (held) startPress(held)
    // The press may have panned or selected; the drag goes by where the pointer is now.
    if (drag.value) session.move(held ? pressAt(event) : at)
    else hover.show(at)
  }

  function endDrag() {
    if (!session.release()) return
    cursorOverride.value = null
    hover.refresh()
  }

  /** A release pins a held Alt-press's measurement, or ends the drag. */
  function onRelease() {
    if (!measurementPin?.release()) endDrag()
  }

  function cancel() {
    measurementPin?.cancel()
    session.cancel()
    cursorOverride.value = null
    editor.setSnapGuides([])
    editor.setLayoutInsertIndicator(null)
    editor.setDropTarget(null)
    guides.clearHoverAndPreview()
  }

  function onDoubleClick(event: MouseEvent) {
    // Double-clicks edit text, values and vectors, which neither a preview nor a viewer does.
    if (editor.state.play || editor.state.viewOnly) return
    const press = pressAt(event)
    const { cx, cy } = press
    if (arrows.open(press) || valueEdit.start(cx, cy)) {
      event.preventDefault()
      event.stopPropagation()
    } else if (!toggleNodeEditVertexAt(editor, cx, cy)) {
      openAt(cx, cy)
    }
  }

  /** The mouse stays the canvas's from its press to its release, also outside the canvas. */
  function onMousePointer(
    name: 'pointerdown' | 'pointerup' | 'pointercancel',
    handle: (canvas: HTMLCanvasElement, event: PointerEvent) => void
  ) {
    useEventListener(canvasRef, name, (event) => {
      if (event.pointerType === 'mouse' && canvasRef.value) handle(canvasRef.value, event)
    })
  }
  function letGoOf(canvas: HTMLCanvasElement, { pointerId }: PointerEvent) {
    if (canvas.hasPointerCapture(pointerId)) canvas.releasePointerCapture(pointerId)
  }
  onMousePointer('pointerdown', (canvas, event) => {
    if (event.button === 0) canvas.setPointerCapture(event.pointerId)
  })
  onMousePointer('pointerup', (canvas, event) => {
    onRelease()
    letGoOf(canvas, event)
  })
  onMousePointer('pointercancel', (canvas, event) => {
    cancel()
    letGoOf(canvas, event)
  })
  useEventListener(canvasRef, 'dblclick', onDoubleClick)
  useEventListener(canvasRef, 'mousedown', onPress)
  useEventListener(canvasRef, 'mousemove', onMove)
  useEventListener(canvasRef, 'mouseup', onRelease)
  useEventListener(window, 'mouseup', endDrag, { capture: true })
  useEventListener(canvasRef, 'mouseleave', hover.leave)

  /** The keys a drag takes for itself, before any shortcut sees them. */
  function dragTakesKey(event: KeyboardEvent, isDown: boolean): boolean {
    if (!drag.value || !isEnabled()) return false
    if (event.code === 'Escape' && isDown && !event.isComposing && session.escapes()) {
      cancel()
      return true
    }
    // Pressed during a move, Space holds the layers in their current parent; the hand tool stays
    // off.
    if (event.code !== 'Space' || drag.value.type !== 'move') return false
    drag.value.keepParents = isDown
    if (isDown) editor.setDropTarget(null)
    return true
  }
  for (const name of ['keydown', 'keyup'] as const) {
    const isDown = name === 'keydown'
    useEventListener(
      window,
      name,
      (event) => {
        if (!dragTakesKey(event, isDown)) return
        event.preventDefault()
        event.stopImmediatePropagation()
      },
      { capture: true }
    )
    useEventListener(window, name, (event) => {
      if (event.code === 'Space') spaceHeld.value = isDown
      if (!isDown || !guides.deleteSelected(event)) hover.setKey(event.code, isDown)
    })
  }
  useEventListener(window, 'blur', () => {
    hover.reset()
    cancel()
  })

  /** Cancels a drag whose layer or tool goes away under it. */
  function cancelIf(...types: Array<NonNullable<typeof session.type.value>>) {
    if (session.type.value && types.includes(session.type.value)) cancel()
  }
  const stopListening = [
    editor.onEditorEvent('rotation:preview-changed', (preview) => {
      if (drag.value?.type === 'rotate' && preview?.nodeId !== drag.value.nodeId) cancel()
    }),
    editor.onEditorEvent('tool:changed', () => {
      if (!isEnabled()) return
      editor.setMeasurementMode('off')
      cancel()
    }),
    editor.onEditorEvent('selection:changed', () => cancelIf('draw', 'rotate')),
    editor.onEditorEvent('page:changed', () => cancelIf('draw', 'rotate')),
    editor.onEditorEvent('graph:replaced', () => cancelIf('draw', 'rotate'))
  ]
  bindShapeBuilder(editor)
  bindVariableWidth(editor)
  useWheelNavigation(canvasRef, editor)
  useWebKitPinch(canvasRef, editor)
  useTouchNavigation(canvasRef, editor, session, {
    press: onPress,
    move: onMove,
    release: endDrag
  })
  onScopeDispose(() => {
    for (const stop of stopListening) stop()
    cancel()
  })

  return {
    drag,
    cursorOverride,
    canvasLabelEdit: labelEdit.edit,
    updateCanvasLabelEdit: labelEdit.update,
    commitCanvasLabelEdit: labelEdit.commit,
    cancelCanvasLabelEdit: labelEdit.cancel,
    arrowLabelEdit: arrows.edit,
    updateArrowLabelEdit: arrows.update,
    commitArrowLabelEdit: arrows.commit,
    cancelArrowLabelEdit: arrows.cancel,
    autoLayoutValueEdit: valueEdit.edit,
    updateAutoLayoutValueEdit: valueEdit.update,
    commitAutoLayoutValueEdit: valueEdit.commit,
    cancelAutoLayoutValueEdit: valueEdit.cancel,
    cleanupInteractions() {
      valueEdit.cancel()
      cancel()
      hover.forgetPointer()
      hover.reset()
    }
  }
}
