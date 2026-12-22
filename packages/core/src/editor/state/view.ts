import { createGuideOverlayState } from '#core/canvas/guides/types'
import { CANVAS_BG_COLOR } from '#core/constants'
import type { EditorState, EditorViewState } from '#core/editor/types'

export function createDefaultEditorViewState(pageId: string): EditorViewState {
  return {
    currentPageId: pageId,
    selectedIds: new Set<string>(),
    marquee: null,
    snapGuides: [],
    guides: createGuideOverlayState(),
    rotationPreview: null,
    dropTargetId: null,
    layoutInsertIndicator: null,
    hoveredNodeId: null,
    transforming: false,
    measurementMode: 'off',
    editingTextId: null,
    penState: null,
    penCursorX: null,
    penCursorY: null,
    pencilStroke: null,
    shapeBuilder: null,
    widthEdit: null,
    autoLayoutHover: null,
    cornerRadiusHandle: null,
    gradientEdit: null,
    blurEdit: null,
    smartSelectionHandle: null,
    panX: 0,
    pageColor: { ...CANVAS_BG_COLOR },
    panY: 0,
    zoom: 1,
    navigation: { phase: 'idle', generation: 0, lastInputAt: 0 },
    renderVersion: 0,
    enteredContainerId: null,
    nodeEditState: null,
    cursorCanvasX: null,
    cursorCanvasY: null,
    play: null
  }
}

/** View fields a copy keeps as they are: a running preview belongs to the canvas that plays it. */
const KEPT_FIELDS: ReadonlySet<string> = new Set<keyof EditorViewState>(['play', 'prototypeLink'])

/** A view of its own, which changes without the one it was copied from. */
export function copyEditorViewState(source: EditorViewState): EditorViewState {
  const copy = { ...source }
  for (const [field, value] of Object.entries(source))
    if (!KEPT_FIELDS.has(field)) Reflect.set(copy, field, structuredClone(value))
  return copy
}

/** The view's part of an editor's state, copied. */
export function pickEditorViewState(state: EditorState): EditorViewState {
  const view = createDefaultEditorViewState(state.currentPageId)
  for (const field of Object.keys(view)) Reflect.set(view, field, Reflect.get(state, field))
  return copyEditorViewState(view)
}
