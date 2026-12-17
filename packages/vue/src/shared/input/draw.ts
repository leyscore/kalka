import { DEFAULT_TEXT_HEIGHT, DEFAULT_TEXT_WIDTH } from '@kalka/core/constants'
import type { Editor } from '@kalka/core/editor'
import type { NodeType, SceneNode } from '@kalka/scene-graph'
import { getWorldMatrix } from '@kalka/scene-graph/coordinate'
import Matrix from '@kalka/scene-graph/matrix'
import type { Vector } from '@kalka/scene-graph/primitives'

import { autoLayoutInsertIndex } from '#vue/shared/input/auto-layout'
import { findDrawParent } from '#vue/shared/input/drop-target'
import { snapMovingEdges } from '#vue/shared/input/resize/snap'
import { optionalEditorState } from '#vue/shared/input/snap'
import { TOOL_TO_NODE } from '#vue/shared/input/types'
import type { DragDraw, DragState } from '#vue/shared/input/types'

/** Maps canvas points into the axes of the parent a layer is drawn in. */
function parentSpace(editor: Editor, parentId: string): DragDraw['toLocal'] {
  const parent = editor.graph.getNode(parentId)
  if (!parent || parent.type === 'CANVAS') return (x, y) => ({ x, y })
  const toLocal = Matrix.invert(getWorldMatrix(parent, editor.graph)) ?? Matrix.identity()
  return (x, y) => {
    const [lx, ly] = Matrix.mapPoints(toLocal, [x, y])
    return { x: lx, y: ly }
  }
}

function startDraw(
  type: NodeType,
  label: string,
  cx: number,
  cy: number,
  editor: Editor,
  setDrag: (d: DragState) => void,
  create: (x: number, y: number, parentId: string) => string = (x, y, parentId) =>
    editor.createShape(type, x, y, 0, 0, parentId)
) {
  editor.undo.beginBatch(label)
  const parentId = findDrawParent(cx, cy, type, editor)
  const toLocal = parentSpace(editor, parentId)
  // Figma rounds both corners of a drawn layer to whole pixels.
  const snap = editor.state.snappingPreferences.pixelGrid ? Math.round : (value: number) => value
  const local = toLocal(cx, cy)
  const start = { x: snap(local.x), y: snap(local.y) }
  const nodeId = create(start.x, start.y, parentId)
  // The corner where drawing starts lands on nearby edges too.
  if (type !== 'TEXT') {
    const landed = snapMovingEdges(
      nodeId,
      'nw',
      { x: start.x, y: start.y, width: 0, height: 0 },
      editor,
      false
    )
    start.x = landed.x
    start.y = landed.y
  }
  if (type === 'TEXT') editor.graph.updateNode(nodeId, { text: '' })
  editor.select([nodeId])
  setDrag(
    createDraw(editor, nodeId, start.x, start.y, toLocal, type === 'LINE', snap, { x: cx, y: cy })
  )
}

export function startTextDraw(
  cx: number,
  cy: number,
  editor: Editor,
  setDrag: (d: DragState) => void
) {
  startDraw('TEXT', 'Create text', cx, cy, editor, setDrag)
}

export function startShapeDraw(
  cx: number,
  cy: number,
  editor: Editor,
  setDrag: (d: DragState) => void
) {
  const tool = editor.state.activeTool
  const nodeType = TOOL_TO_NODE[tool]
  if (!nodeType) return

  if (tool === 'ARROW') {
    startDraw(nodeType, 'Create arrow', cx, cy, editor, setDrag, (x, y, parentId) =>
      editor.createArrow(x, y, 0, 0, parentId)
    )
    return
  }
  startDraw(nodeType, 'Create shape', cx, cy, editor, setDrag)
}

const LINE_ANGLE_STEP = 45

/** A line from the start point to the cursor: its length, no height, and the angle as rotation. */
function lineGeometry(d: DragDraw, dx: number, dy: number, shiftKey: boolean): Partial<SceneNode> {
  let angle = (Math.atan2(dy, dx) * 180) / Math.PI
  // Shift snaps the angle to steps of 45°.
  if (shiftKey) angle = Math.round(angle / LINE_ANGLE_STEP) * LINE_ANGLE_STEP
  return { x: d.startX, y: d.startY, width: Math.hypot(dx, dy), height: 0, rotation: angle }
}

export function handleDrawMove(
  d: DragDraw,
  cx: number,
  cy: number,
  shiftKey: boolean,
  disableSnapping = false
) {
  const point = d.toLocal(cx, cy)
  let w = d.snap(point.x) - d.startX
  let h = d.snap(point.y) - d.startY
  if (d.line) {
    d.update(lineGeometry(d, w, h, shiftKey))
    return
  }

  if (shiftKey) {
    const size = Math.max(Math.abs(w), Math.abs(h))
    w = Math.sign(w) * size
    h = Math.sign(h) * size
  }

  const rect = {
    x: w < 0 ? d.startX + w : d.startX,
    y: h < 0 ? d.startY + h : d.startY,
    width: Math.abs(w),
    height: Math.abs(h)
  }
  // The corner under the pointer lands on nearby edges, as in Figma; a square keeps its sides.
  const handle = `${h < 0 ? 'n' : 's'}${w < 0 ? 'w' : 'e'}` as const
  d.update(shiftKey ? rect : d.snapEdges(rect, handle, disableSnapping))
}

/** Gives a layer made by a click its default size; returns whether it was only clicked. */
function settleDrawnSize(preview: ReturnType<Editor['beginNodePreview']>, node: SceneNode) {
  const clicked = node.width < 2 && node.height < 2
  if (node.type === 'TEXT') {
    preview.update(node.id, {
      width: clicked ? DEFAULT_TEXT_WIDTH : node.width,
      height: clicked ? DEFAULT_TEXT_HEIGHT : node.height,
      textAutoResize: clicked ? 'WIDTH_AND_HEIGHT' : 'NONE'
    })
  } else if (node.type === 'LINE' && node.width < 2) {
    preview.update(node.id, { width: 100, height: 0, rotation: 0 })
    return true
  } else if (clicked) {
    preview.update(node.id, { width: 100, height: 100 })
  }
  return clicked
}

/**
 * A layer drawn into an auto layout frame takes its place in the flow where the drawing started,
 * as in Figma, rather than at the end.
 */
function placeInFlow(editor: Editor, node: SceneNode, at: Vector) {
  const parent = editor.graph.getNode(node.parentId ?? '')
  if (!parent || parent.layoutMode === 'NONE') return
  const flows = parent.layoutMode === 'HORIZONTAL' || parent.layoutMode === 'VERTICAL'
  if (flows && node.layoutPositioning !== 'ABSOLUTE') {
    const index = autoLayoutInsertIndex(parent, at.x, at.y, editor, new Set([node.id]))
    if (parent.childIds.indexOf(node.id) !== index) {
      editor.reorderChildWithUndo(node.id, parent.id, index)
      return
    }
  }
  editor.runLayoutForNode(parent.id)
}

function createDraw(
  editor: Editor,
  nodeId: string,
  startX: number,
  startY: number,
  toLocal: DragDraw['toLocal'],
  line: boolean,
  snap: DragDraw['snap'],
  canvasStart: Vector
): DragDraw {
  const graph = editor.graph
  const preview = editor.beginNodePreview('Draw dimensions')
  let finished = false

  const clearGuides = () => optionalEditorState(editor)?.snapGuides.splice(0)

  function cancel() {
    if (finished) return
    finished = true
    clearGuides()
    preview.cancel()
    // Never replay an old document's creation undo against a replacement graph.
    if (editor.graph === graph) editor.undo.rollbackBatch()
  }

  function commit() {
    if (finished) return
    if (preview.closed || editor.graph !== graph) {
      cancel()
      return
    }
    finished = true
    clearGuides()
    const node = graph.getNode(nodeId)
    try {
      const clicked = node ? settleDrawnSize(preview, node) : false
      preview.commit()
      if (node) placeInFlow(editor, node, canvasStart)
      // A frame made by a click, not drawn over anything, takes nothing in.
      if (node?.type === 'SECTION' || (node?.type === 'FRAME' && !clicked)) {
        editor.adoptCoveredLayers(node.id)
      }
      editor.undo.commitBatch()
    } catch (error) {
      preview.cancel()
      editor.undo.rollbackBatch()
      throw error
    }
    // Figma's Keep tool selected after use leaves the tool on, except for text, which is edited.
    if (!editor.state.keepToolSelected || node?.type === 'TEXT') editor.setTool('SELECT')
    if (node?.type === 'TEXT') editor.startTextEditing(node.id)
  }

  // Creation itself is already an edit: avoid rebuilding the backing on the first held frame.
  try {
    preview.update(nodeId, { x: startX, y: startY })
  } catch (error) {
    cancel()
    throw error
  }

  return {
    type: 'draw',
    startX,
    startY,
    toLocal,
    line,
    snap,
    snapEdges: (rect, handle, disable) => snapMovingEdges(nodeId, handle, rect, editor, disable),
    nodeId,
    update: (changes) => {
      if (!finished) preview.update(nodeId, changes)
    },
    commit,
    cancel
  }
}
