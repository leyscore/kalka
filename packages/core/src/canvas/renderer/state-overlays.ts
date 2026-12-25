import { pick } from 'es-toolkit/object'

import type { SceneGraph } from '@kalka/scene-graph'

import type { RenderOverlays } from '#core/canvas/renderer/types'
import { playIslandRoots } from '#core/editor/play/islands'
import type { EditorState } from '#core/editor/types'

/** What shows over the design whether it is being edited or previewed. */
function sharedOverlays(state: EditorState): RenderOverlays {
  return {
    ...pick(state, [
      'autoLayoutHover',
      'codeFocusNodeId',
      'designIssues',
      'dropTargetId',
      'editingTextId',
      'enteredContainerId',
      'guides',
      'layoutInsertIndicator',
      'marquee',
      'measurementMode',
      'pencilStroke',
      'presenceCursors',
      'rotationPreview',
      'shapeBuilder',
      'snapGuides',
      'transforming',
      'widthEdit'
    ]),
    showLayoutGrids: state.showLayoutGrids !== false,
    penState: state.penState && {
      ...state.penState,
      cursorX: state.penCursorX ?? undefined,
      cursorY: state.penCursorY ?? undefined
    },
    nodeEditState: state.nodeEditState ?? null
  }
}

/** The handles, outlines and connections that only show in a document being edited. */
function editingOverlays(state: EditorState): RenderOverlays {
  return {
    ...pick(state, [
      'blurEdit',
      'cornerRadiusHandle',
      'gradientEdit',
      'hoveredNodeId',
      'smartSelectionHandle'
    ]),
    showPixelGrid: state.showPixelGrid !== false,
    outlines: state.outlineMode
      ? { mode: state.outlineMode, hiddenLayers: state.outlineHiddenLayers === true }
      : null,
    showMaskOutlines: state.showMaskOutlines === true,
    showFrameOutlines: state.showFrameOutlines === true,
    prototyping: state.prototyping === true,
    prototypeLink: state.prototypeLink ?? null,
    showScreenArrows: state.showScreenArrows !== false,
    screenArrowDrag: state.screenArrowDrag ?? null,
    pickedScreenArrow: state.pickedScreenArrow ?? null,
    smartSelection: state.activeTool === 'SELECT' && !state.viewOnly
  }
}

/**
 * What the canvas draws over the design for a view state. A preview shows the design as it runs,
 * so it leaves out everything there is to edit it with.
 */
export function overlaysFromEditorState(
  state: EditorState,
  graph: SceneGraph,
  textEditor: RenderOverlays['textEditor']
): RenderOverlays {
  const shared = { ...sharedOverlays(state), textEditor }
  if (state.play === null) return { ...shared, ...editingOverlays(state), playing: false }
  const islands = playIslandRoots(graph, state.currentPageId)
  return { ...shared, playing: true, playIslands: new Set(islands) }
}
