import type { Ref } from 'vue'

import { computeGuideRedline, hitTestGuides } from '@kalka/core/canvas'
import type { Editor } from '@kalka/core/editor'

import { RULER_THICKNESS } from '#vue/canvas/svg-overlay/look'
import type { canvasToLocalPoint } from '#vue/shared/input/geometry'
import { startsDrag } from '#vue/shared/input/press'
import type { DragGuide, DragState } from '#vue/shared/input/types'

type Axis = DragGuide['axis']

interface GuideInputOptions {
  editor: Editor
  canvasRef: Ref<HTMLCanvasElement | null>
  /** A point of the canvas in the axes of a layer. */
  canvasToLocal(
    this: void,
    cx: number,
    cy: number,
    layerId: string
  ): ReturnType<typeof canvasToLocalPoint>
  /** Shows a cursor in place of the tool's, or gives it back. */
  setCursor(this: void, cursor: string | null): void
  setDrag(this: void, drag: DragState): void
  /** Whether the canvas draws its rulers now; without them, its edges are plain canvas. */
  rulersShown?: () => boolean
}

const GUIDE_CURSOR: Record<Axis, string> = { x: 'ew-resize', y: 'ns-resize' }

/** The frame on the page that is selected alone, which a guide dragged with Alt measures. */
export function selectedTopLevelGuideFrameId({ graph, state }: Editor): string | null {
  const [id, other] = state.selectedIds
  const node = id && !other ? graph.getNode(id) : undefined
  return node?.type === 'FRAME' && node.parentId === state.currentPageId ? node.id : null
}

/** The guides a press on a ruler starts, by its axis; the corner where rulers meet has none. */
function rulerAxis(sx: number, sy: number): Axis | null {
  const isOnLeft = sx < RULER_THICKNESS
  const isOnTop = sy < RULER_THICKNESS
  if (isOnLeft === isOnTop) return null
  return isOnTop ? 'y' : 'x'
}

/** Ruler guides on the canvas: pulled out of a ruler, moved, copied with Alt, or thrown back. */
export function createGuideInput(options: GuideInputOptions) {
  const { canvasRef, editor, canvasToLocal, setDrag, setCursor, rulersShown = () => true } = options

  function rulerAt(sx: number, sy: number): Axis | null {
    return rulersShown() ? rulerAxis(sx, sy) : null
  }

  function guideAt(sx: number, sy: number) {
    const { panX, panY, zoom, currentPageId } = editor.state
    const { clientWidth: width = 0, clientHeight: height = 0 } = canvasRef.value ?? {}
    const viewport = { panX, panY, zoom, width, height }
    return hitTestGuides(editor.graph, currentPageId, viewport, sx, sy)
  }

  /** The frame or component under a point, which a guide dropped there belongs to, or the page. */
  function ownerAt(cx: number, cy: number): string {
    const { graph, state } = editor
    let node = graph.hitTestDeep(cx, cy, state.currentPageId) ?? undefined
    while (node && node.type !== 'FRAME' && node.type !== 'COMPONENT')
      node = graph.getNode(node.parentId ?? '')
    return node?.id ?? state.currentPageId
  }

  /** Where a point falls along the axis of a guide, in its owner's own axes. */
  function positionIn(ownerId: string, axis: Axis, cx: number, cy: number): number {
    const owner = editor.graph.getNode(ownerId)
    if (!owner || owner.type === 'CANVAS') return axis === 'x' ? cx : cy
    const { lx, ly } = canvasToLocal(cx, cy, ownerId)
    return axis === 'x' ? lx : ly
  }

  function pickUp(
    guide: Pick<DragGuide, 'axis' | 'ownerId' | 'position' | 'source' | 'duplicate'>,
    x: number,
    y: number
  ) {
    setDrag({ type: 'guide', ...guide, pressed: { x, y }, pointer: { x, y }, moved: false })
  }

  function updateHover(sx: number, sy: number): string | null {
    const axis = rulerAt(sx, sy)
    const hit = axis ? null : guideAt(sx, sy)
    editor.setHoveredGuide(hit && { ownerId: hit.ownerId, guideId: hit.guideId })
    const pointed = axis ?? hit?.axis
    return pointed ? GUIDE_CURSOR[pointed] : null
  }

  function tryStartExisting(sx: number, sy: number, duplicate = false): boolean {
    const hit = rulerAt(sx, sy) ? null : guideAt(sx, sy)
    if (!hit) return false
    const { axis, ownerId, guideId, position } = hit
    editor.setSelectedGuide({ ownerId, guideId })
    editor.setHoveredGuide(null)
    setCursor(GUIDE_CURSOR[axis])
    pickUp({ axis, ownerId, position, source: { ownerId, guideId }, duplicate }, sx, sy)
    return true
  }

  function tryStartFromRuler(sx: number, sy: number, cx: number, cy: number): boolean {
    const axis = 'showRulers' in editor.state && editor.state.showRulers ? rulerAt(sx, sy) : null
    if (!axis) return false
    const ownerId = ownerAt(cx, cy)
    const position = positionIn(ownerId, axis, cx, cy)
    pickUp({ axis, ownerId, position, source: null, duplicate: false }, sx, sy)
    return true
  }

  /** Moves the guide under the pointer; `redlines` keeps it on a frame and measures it there. */
  function handleMove(
    drag: DragGuide,
    sx: number,
    sy: number,
    cx: number,
    cy: number,
    redlines?: { frameId: string; deep: boolean }
  ) {
    const { axis, pressed } = drag
    drag.pointer = { x: sx, y: sy }
    drag.moved ||= startsDrag(sx - pressed.x, sy - pressed.y)
    if (!drag.moved) return

    setCursor(GUIDE_CURSOR[axis])
    drag.ownerId = redlines?.frameId ?? ownerAt(cx, cy)
    drag.position = positionIn(drag.ownerId, axis, cx, cy)
    const { ownerId, position, source, duplicate } = drag
    editor.setGuidePreview({
      ownerId,
      axis,
      position,
      source: duplicate ? undefined : (source ?? undefined)
    })
    const { graph, state } = editor
    editor.setGuideRedline(
      redlines
        ? computeGuideRedline(graph, state.currentPageId, ownerId, axis, position, redlines.deep)
        : null
    )
  }

  /** Adds a guide where the drag ended, and selects it; a copy needs its source still there. */
  function place({ axis, ownerId, position, source }: DragGuide) {
    const guides = source && editor.graph.getNode(source.ownerId)?.guides
    if (source && !guides?.some(({ id }) => id === source.guideId)) return
    const guideId = editor.addGuide(ownerId, axis, position)
    if (guideId) editor.setSelectedGuide({ ownerId, guideId })
  }

  /** Puts the pressed guide where the drag ended, in another frame if it ended over one. */
  function relocate({ ownerId, position }: DragGuide, source: NonNullable<DragGuide['source']>) {
    const { guideId } = source
    if (ownerId === source.ownerId) editor.moveGuide(ownerId, guideId, position)
    else editor.transferGuide(source.ownerId, ownerId, guideId, position)
    editor.setSelectedGuide({ ownerId, guideId })
  }

  /** A guide let go on a ruler is thrown away, except the one a copy was taken from. */
  function discard({ source, duplicate }: DragGuide) {
    if (!source || duplicate) return
    editor.removeGuide(source.ownerId, source.guideId)
    editor.setSelectedGuide(null)
  }

  function finish(drag: DragGuide) {
    const { moved, pointer, source, duplicate } = drag
    if (moved) {
      if (Math.min(pointer.x, pointer.y) < RULER_THICKNESS) discard(drag)
      else if (source && !duplicate) relocate(drag, source)
      else place(drag)
    }
    clearHoverAndPreview()
  }

  /** Delete takes away the selected guide, unless it is typed in a text. */
  function deleteSelected(event: KeyboardEvent): boolean {
    if (event.code !== 'Delete' && event.code !== 'Backspace') return false
    const { guides, editingTextId } = editor.state
    const selected = editingTextId ? null : guides.selected
    if (!selected || !editor.removeGuide(selected.ownerId, selected.guideId)) return false
    event.preventDefault()
    editor.setSelectedGuide(null)
    return true
  }

  function clearHoverAndPreview() {
    editor.setGuidePreview(null)
    editor.setGuideRedline(null)
    editor.setHoveredGuide(null)
  }

  return {
    tryStartExisting,
    tryStartFromRuler,
    updateHover,
    handleMove,
    finish,
    deleteSelected,
    clearHoverAndPreview
  }
}
