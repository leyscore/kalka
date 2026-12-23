import type { Editor, Tool } from '@kalka/core/editor'
import { drawnLayers, type NodeType, type SceneNode } from '@kalka/scene-graph'
import { getWorldMatrix } from '@kalka/scene-graph/coordinate'
import Matrix from '@kalka/scene-graph/matrix'
import type { Vector } from '@kalka/scene-graph/primitives'

import { autoLayoutInsertIndex } from '#vue/shared/input/auto-layout'
import { findDrawParent } from '#vue/shared/input/drop-target'
import { snapMovingEdges } from '#vue/shared/input/resize/snap'
import { optionalEditorState } from '#vue/shared/input/snap'
import type { DragDraw, DragState } from '#vue/shared/input/types'

/** Size a text has until its first letter, when a click made it. */
const CLICKED_TEXT = { width: 200, height: 24 }

type SetDrag = (d: DragState) => void

/** The tools that draw the layer they are named after; the arrow tool draws a line. */
const SHAPE_TOOLS: readonly (Tool & NodeType)[] = [
  'FRAME',
  'SECTION',
  'RECTANGLE',
  'ELLIPSE',
  'POLYGON',
  'STAR',
  'LINE'
]

function drawnType(tool: Tool): NodeType | undefined {
  return tool === 'ARROW' ? 'LINE' : SHAPE_TOOLS.find((shape) => shape === tool)
}

/** The size a click makes, without drawing. */
const CLICKED_SIDE = 100
/** Drawn smaller than this on both sides is a click. */
const MIN_DRAWN_SIDE = 2
/** Shift turns a line by these steps. */
const LINE_ANGLE_STEP = 45

/** The parent may be rotated or flipped, so pointer positions go through its inverse matrix. */
function parentSpace(editor: Editor, parentId: string): DragDraw['toLocal'] {
  const parent = editor.graph.getNode(parentId)
  const toLocal =
    parent &&
    parent.type !== 'CANVAS' &&
    Matrix.invert(getWorldMatrix(parent, drawnLayers(editor.graph)))
  return (x, y) => (toLocal ? Matrix.mapPoint(toLocal, { x, y }) : { x, y })
}

/**
 * A line layer has no height: the drag sets its length and rotation. Shift keeps to fixed angles.
 */
function lineChanges(d: DragDraw, dx: number, dy: number, shiftKey: boolean): Partial<SceneNode> {
  const angle = (Math.atan2(dy, dx) * 180) / Math.PI
  const rotation = shiftKey ? Math.round(angle / LINE_ANGLE_STEP) * LINE_ANGLE_STEP : angle
  return { ...d.start, width: Math.hypot(dx, dy), height: 0, rotation }
}

export function handleDrawMove(
  d: DragDraw,
  cx: number,
  cy: number,
  shiftKey: boolean,
  disableSnapping = false
) {
  const pointer = d.toLocal(cx, cy)
  const dx = d.snap(pointer.x) - d.start.x
  const dy = d.snap(pointer.y) - d.start.y
  if (d.line) {
    d.update(lineChanges(d, dx, dy, shiftKey))
    return
  }
  // Shift draws a square, as long as the longer side; a side not drawn at all stays flat.
  const side = Math.max(Math.abs(dx), Math.abs(dy))
  const width = shiftKey ? Math.abs(Math.sign(dx)) * side : Math.abs(dx)
  const height = shiftKey ? Math.abs(Math.sign(dy)) * side : Math.abs(dy)
  const rect = {
    x: dx < 0 ? d.start.x - width : d.start.x,
    y: dy < 0 ? d.start.y - height : d.start.y,
    width,
    height
  }
  // The corner under the pointer lands on nearby edges, as in Figma; a square keeps its sides.
  const corner = `${dy < 0 ? 'n' : 's'}${dx < 0 ? 'w' : 'e'}` as const
  d.update(shiftKey ? rect : d.snapEdges(rect, corner, disableSnapping))
}

/** The size a click gives a layer, or what drawing a text fixes; null keeps what was drawn. */
function settledSize(node: SceneNode, clicked: boolean): Partial<SceneNode> | null {
  if (node.type === 'TEXT') {
    const { width, height } = node
    return clicked
      ? {
          width: CLICKED_TEXT.width,
          height: CLICKED_TEXT.height,
          textAutoResize: 'WIDTH_AND_HEIGHT'
        }
      : { width, height, textAutoResize: 'NONE' }
  }
  if (!clicked) return null
  if (node.type === 'LINE') return { width: CLICKED_SIDE, height: 0, rotation: 0 }
  return { width: CLICKED_SIDE, height: CLICKED_SIDE }
}

/** Whether a layer was only clicked into place; a line has no height to go by. */
function wasClicked({ type, width, height }: SceneNode): boolean {
  return width < MIN_DRAWN_SIDE && (type === 'LINE' || height < MIN_DRAWN_SIDE)
}

/**
 * A layer drawn into an auto layout frame takes its place in the flow where the drawing started,
 * as in Figma, rather than at the end.
 */
function placeInFlow(editor: Editor, node: SceneNode, at: Vector) {
  const parent = editor.graph.getNode(node.parentId ?? '')
  if (!parent || parent.layoutMode === 'NONE') return
  if (parent.layoutMode !== 'GRID' && node.layoutPositioning !== 'ABSOLUTE') {
    const index = autoLayoutInsertIndex(parent, at.x, at.y, editor, new Set([node.id]))
    if (parent.childIds.indexOf(node.id) !== index) {
      editor.reorderChildWithUndo(node.id, parent.id, index)
      return
    }
  }
  editor.runLayoutForNode(parent.id)
}

interface Drawing extends Pick<DragDraw, 'nodeId' | 'start' | 'toLocal' | 'snap'> {
  line: boolean
  /** The press on the canvas. */
  pressedAt: Vector
}

/**
 * The drag that sizes a new layer. The layer is already in the document, in an open undo step
 * that the release closes and a cancel takes back.
 */
function drawDrag(editor: Editor, drawing: Drawing): DragDraw {
  const { graph } = editor
  const { nodeId, start, pressedAt, ...drawn } = drawing
  const preview = editor.beginNodePreview('Draw dimensions')
  let open = true

  function close() {
    open = false
    const state = optionalEditorState(editor)
    if (state) state.snapGuides = []
  }

  function cancel() {
    if (!open) return
    close()
    preview.cancel()
    // Opening another document mid-drag swaps the graph; its history has no such batch to undo.
    if (editor.graph === graph) editor.undo.rollbackBatch()
  }

  /** Records the drawn layer, with the layers it takes in. */
  function record(node: SceneNode | undefined) {
    const clicked = node ? wasClicked(node) : false
    const size = node && settledSize(node, clicked)
    if (size) preview.update(nodeId, size)
    preview.commit()
    if (node) placeInFlow(editor, node, pressedAt)
    // Only a frame dragged out by hand adopts what it covers. One placed with a click does not.
    if (node?.type === 'SECTION' || (node?.type === 'FRAME' && !clicked))
      editor.adoptCoveredLayers(nodeId)
    editor.undo.commitBatch()
  }

  function commit() {
    if (!open) return
    if (preview.closed || editor.graph !== graph) {
      cancel()
      return
    }
    close()
    const node = graph.getNode(nodeId)
    try {
      record(node)
    } catch (error) {
      preview.cancel()
      editor.undo.rollbackBatch()
      throw error
    }
    // Figma's Keep tool selected after use leaves the tool on, except for text, which is edited.
    const isText = node?.type === 'TEXT'
    if (isText || !editor.state.keepToolSelected) editor.setTool('SELECT')
    if (isText) editor.startTextEditing(nodeId)
  }

  // The new layer gets its first size as a preview, which is cheap enough to repeat on every move.
  try {
    preview.update(nodeId, { ...start })
  } catch (error) {
    cancel()
    throw error
  }

  const drag: DragDraw = {
    type: 'draw',
    ...drawn,
    nodeId,
    start,
    snapEdges: (rect, handle, disable) =>
      snapMovingEdges(drag, nodeId, handle, rect, editor, disable),
    update(changes) {
      if (open) preview.update(nodeId, changes)
    },
    commit,
    cancel
  }
  return drag
}

/** Adds a layer of no size under the press, selects it, and starts the drag that sizes it. */
function startDraw(
  type: NodeType,
  label: string,
  pressedAt: Vector,
  editor: Editor,
  setDrag: SetDrag,
  create: (at: Vector, parentId: string) => string
) {
  editor.undo.beginBatch(label)
  const parentId = findDrawParent(pressedAt.x, pressedAt.y, type, editor)
  const toLocal = parentSpace(editor, parentId)
  // Pixel snapping applies to the start as well, so a drawn layer never has fractional bounds.
  const snap = editor.state.snappingPreferences.pixelGrid ? Math.round : (value: number) => value
  const local = toLocal(pressedAt.x, pressedAt.y)
  const pressed = { x: snap(local.x), y: snap(local.y) }
  const nodeId = create(pressed, parentId)
  // The corner where drawing starts lands on nearby edges too.
  const start =
    type === 'TEXT'
      ? pressed
      : snapMovingEdges({}, nodeId, 'nw', { ...pressed, width: 0, height: 0 }, editor, false)
  if (type === 'TEXT') editor.graph.updateNode(nodeId, { text: '' })
  editor.select([nodeId])
  const line = type === 'LINE'
  setDrag(drawDrag(editor, { nodeId, start, toLocal, snap, line, pressedAt }))
}

export function startTextDraw(cx: number, cy: number, editor: Editor, setDrag: SetDrag) {
  startDraw('TEXT', 'Create text', { x: cx, y: cy }, editor, setDrag, ({ x, y }, parentId) =>
    editor.createShape('TEXT', x, y, 0, 0, parentId)
  )
}

export function startShapeDraw(cx: number, cy: number, editor: Editor, setDrag: SetDrag) {
  const tool = editor.state.activeTool
  const type = drawnType(tool)
  if (!type) return
  const isArrow = tool === 'ARROW'
  const label = isArrow ? 'Create arrow' : 'Create shape'
  startDraw(type, label, { x: cx, y: cy }, editor, setDrag, ({ x, y }, parentId) =>
    isArrow
      ? editor.createArrow(x, y, 0, 0, parentId)
      : editor.createShape(type, x, y, 0, 0, parentId)
  )
}
