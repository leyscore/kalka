import { createGuideOverlayState } from '#core/canvas/guides/types'
import { CANVAS_BG_COLOR } from '#core/constants'
import type { EditorState, EditorViewState } from '#core/editor/types'

/** What a view shows of a drag while there is none. */
export const noDrag = () => ({
  transforming: false,
  carried: null,
  hoveredNodeId: null,
  dropTargetId: null,
  layoutInsertIndicator: null,
  measurementMode: 'off' as const,
  guides: createGuideOverlayState(),
  snapGuides: []
})

/** What the tools and the handles draw over the layers. */
const OVERLAYS = [
  'marquee',
  'penState',
  'penCursorX',
  'penCursorY',
  'pencilStroke',
  'nodeEditState',
  'shapeBuilder',
  'widthEdit',
  'rotationPreview',
  'cornerRadiusHandle',
  'smartSelectionHandle',
  'gradientEdit',
  'blurEdit',
  'autoLayoutHover'
] as const
type Overlay = (typeof OVERLAYS)[number]

/** None of them drawing. */
const noOverlays = () =>
  Object.fromEntries(OVERLAYS.map((overlay) => [overlay, null])) as Record<Overlay, null>

/** A view of a page as it opens: at full size, with nothing selected. */
export const createDefaultEditorViewState = (pageId: string): EditorViewState => ({
  ...noDrag(),
  ...noOverlays(),
  currentPageId: pageId,
  pageColor: { ...CANVAS_BG_COLOR },
  play: null,
  selectedIds: new Set(),
  enteredContainerId: null,
  editingTextId: null,
  zoom: 1,
  panX: 0,
  panY: 0,
  cursorCanvasX: null,
  cursorCanvasY: null,
  navigation: { phase: 'idle', generation: 0, lastInputAt: 0 },
  renderVersion: 0
})

/** View fields a copy keeps as they are: a running preview belongs to the canvas that plays it. */
const KEPT_FIELDS: ReadonlySet<string> = new Set<keyof EditorViewState>([
  'play',
  'prototypeLink',
  'screenArrowDrag'
])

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
