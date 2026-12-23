import { omit, pick, pickBy } from 'es-toolkit/object'
import { isEmptyObject } from 'es-toolkit/predicate'
import { toRaw } from 'vue'

import { drawingHolding, type Editor } from '@kalka/core/editor'
import {
  cloneInstanceOverrideState,
  findInstanceAncestor,
  recordInstanceOverride,
  writtenArtboard,
  type InstanceOverrideState,
  type SceneNode
} from '@kalka/scene-graph'
import { createResizeSnapshot } from '@kalka/scene-graph/resize'

import { commitCellResize } from '#vue/shared/input/resize/cell'
import { movedEdges } from '#vue/shared/input/resize/rect'
import { optionalEditorState } from '#vue/shared/input/snap'
import type { DragResize } from '#vue/shared/input/types'

const RECT_FIELDS = ['x', 'y', 'width', 'height'] as const

/**
 * What the resize leaves on a layer, copied from its preview. A field the layer has nothing in is
 * left out: writing it would drop what an imported file says about it. Text on a path is the
 * exception, since its resize empties the outlines on purpose. So are the borders of an element of
 * a page kept as it was written, which have the width its code gives them.
 */
function resizedFields(node: SceneNode): Partial<SceneNode> {
  const { x, y, width, height, ...drawn } = createResizeSnapshot(node)
  const { vectorNetwork, fillGeometry, strokeGeometry, derivedTextGlyphs, strokes } = drawn
  const { textPathBox, textPathData } = drawn
  return {
    x,
    y,
    width,
    height,
    ...(vectorNetwork && { vectorNetwork }),
    ...(fillGeometry.length > 0 && { fillGeometry }),
    ...((strokeGeometry.length > 0 || textPathBox) && { strokeGeometry }),
    ...(derivedTextGlyphs?.length && { derivedTextGlyphs }),
    ...(textPathBox && { textPathBox }),
    ...(textPathData && { textPathData }),
    ...(strokes.length > 0 && node.writtenElement === null && { strokes })
  }
}

/**
 * Forgets what an imported file says about a resized layer's size and outlines. The rest of the
 * import survives a resize, but an export prefers these to the layer's own fields, so they would
 * bring the old size back.
 */
function forgetImportedGeometry(nodeId: string, editor: Editor) {
  const node = editor.graph.getNode(nodeId)
  if (!node) return
  const stale = ['fillGeometry', 'strokeGeometry', 'strokeWeight']
  // On a vector it is the old shape. On text it is the path the letters follow, which stays.
  if (node.type !== 'TEXT') stale.push('vectorData')
  const { fig } = node.source
  const rawNodeFields = omit(fig.rawNodeFields, stale)
  editor.graph.setNodeFieldsRaw(nodeId, {
    source: { ...node.source, fig: { ...fig, rawSize: null, rawTransform: null, rawNodeFields } }
  })
}

/**
 * Commits a resize recording, as an instance's own changes, only the fields of the box it changed
 * on the resized layer. In Figma a layer inside an instance that its constraints place keeps
 * following the component, so a later edit of the component still reaches it.
 */
function keepingOnlyOwnOverrides(
  editor: Editor,
  nodeId: string,
  ownFields: readonly string[],
  placedIds: Iterable<string>,
  commit: () => void
) {
  const before = new Map<string, InstanceOverrideState>()
  for (const id of [nodeId, ...placedIds]) {
    const instance = findInstanceAncestor(editor.graph, id)
    if (instance && !before.has(instance.id))
      before.set(instance.id, cloneInstanceOverrideState(instance.instanceOverrides))
  }
  commit()
  for (const [id, instanceOverrides] of before) editor.graph.updateNode(id, { instanceOverrides })
  if (before.size > 0) recordInstanceOverride(editor.graph, nodeId, ownFields)
}

/** The box and CSS the layer had at the press. */
function boxBefore({ before }: DragResize) {
  return { ...pick(before, RECT_FIELDS), style: { ...before.style } }
}

/** Records the resize of a layer that holds others, with the places it gave them. */
function commitWithDescendants(
  d: DragResize,
  inside: NonNullable<DragResize['inside']>,
  resized: Partial<SceneNode>,
  editor: Editor
) {
  const { graph } = editor
  const placed = new Map<string, Partial<SceneNode>>()
  for (const id of inside.keys()) {
    const child = graph.getNode(id)
    if (child) placed.set(id, resizedFields(child))
  }
  const original = boxBefore(d)
  endPreview(d, editor)

  const changed = RECT_FIELDS.filter((field) => resized[field] !== d.before[field])
  keepingOnlyOwnOverrides(editor, d.nodeId, changed, placed.keys(), () =>
    graph.preserveSourceMetadataDuring(() => {
      editor.updateNode(d.nodeId, resized)
      for (const [id, fields] of placed) editor.updateNode(id, fields)
    })
  )
  for (const id of [d.nodeId, ...placed.keys()]) forgetImportedGeometry(id, editor)
  editor.commitGroupResize(d.nodeId, original, inside)
  editor.requestRepaint()
}

function commitAlone(d: DragResize, resized: Partial<SceneNode>, editor: Editor) {
  const box = boxBefore(d)
  editor.graph.updateNodePreview(d.nodeId, box)
  editor.graph.preserveSourceMetadataDuring(() => editor.updateNode(d.nodeId, resized))
  forgetImportedGeometry(d.nodeId, editor)
  const { vectorNetwork, fillGeometry, strokeGeometry, derivedTextGlyphs } = d.before
  const { strokes, textPathData, textPathBox } = d.before
  // Undo only carries what the layer drew, so that undoing a plain box stays light.
  editor.commitResize(d.nodeId, {
    ...box,
    ...((vectorNetwork || resized.vectorNetwork) && { vectorNetwork }),
    ...(fillGeometry.length > 0 && { fillGeometry }),
    ...(strokeGeometry.length > 0 && { strokeGeometry }),
    ...(derivedTextGlyphs?.length && { derivedTextGlyphs }),
    ...(resized.strokes && { strokes }),
    ...(textPathData && { textPathData }),
    ...(textPathBox && { textPathBox })
  })
}

/** Whether a page kept as it was written lays out what is in a layer, or draws it in one of its SVGs. */
function isInPage({ graph }: Editor, node: SceneNode): boolean {
  if (node.writtenElement === null && !node.written) return false
  return writtenArtboard(graph, node) !== null && !drawingHolding(graph, node.parentId)
}

/**
 * Records the resize of an element of a page: the sides that were dragged, alone. Its page lays
 * out what is in it, whose sizes would otherwise be written into the code for good.
 */
function commitInPage(d: DragResize, resized: Partial<SceneNode>, editor: Editor) {
  const { before, handle, nodeId } = d
  const original = boxBefore(d)
  const { x: beside, y: above } = movedEdges(handle)
  const { width = before.width, height = before.height } = resized
  // Shift keeps the proportions, which sizes the side across the edge dragged too.
  const isScaled = Math.abs(width * before.height - height * before.width) < before.width
  const sides = [
    ...(beside !== null || isScaled ? (['x', 'width'] as const) : []),
    ...(above !== null || isScaled ? (['y', 'height'] as const) : [])
  ]
  const changes = pickBy(pick(resized, sides), (value, side) => value !== before[side])
  endPreview(d, editor)
  if (isEmptyObject(changes)) return
  keepingOnlyOwnOverrides(editor, nodeId, Object.keys(changes), [], () =>
    editor.graph.preserveSourceMetadataDuring(() => editor.updateNode(nodeId, changes))
  )
  forgetImportedGeometry(nodeId, editor)
  editor.commitResize(nodeId, original)
  editor.requestRepaint()
}

/**
 * Puts the layers back as they were at the press. Those that a page kept as it was written has
 * laid out meanwhile stay where it put them: given their old boxes, they would be drawn as if a
 * gesture held them there, and the page measured again around them without end.
 */
function endPreview(d: DragResize, { graph }: Editor) {
  graph.updateNodePreview(d.nodeId, boxBefore(d))
  for (const [id, before] of d.inside ?? []) {
    if (graph.getNode(id)?.writtenElement != null && !d.placed?.has(id)) continue
    graph.updateNodePreview(id, { ...before, style: { ...before.style } })
  }
}

function commitResizedLayer(d: DragResize, editor: Editor) {
  const state = optionalEditorState(editor)
  if (state) state.snapGuides = []
  if (commitCellResize(d, editor)) return
  const node = editor.graph.getNode(d.nodeId)
  if (!node) return
  const resized = resizedFields(node)
  if (isInPage(editor, node)) commitInPage(d, resized, editor)
  else if (d.inside) commitWithDescendants(d, d.inside, resized, editor)
  else commitAlone(d, resized, editor)
}

/** Records the previewed size as one undo step. */
export function commitResizePreview(drag: DragResize, editor: Editor) {
  const d = toRaw(drag)
  if (editor.graph.getNode(d.nodeId)?.type !== 'SECTION') {
    commitResizedLayer(d, editor)
    return
  }
  // Sections adopt whatever ends up inside their new bounds.
  editor.undo.runBatch('Resize', () => {
    commitResizedLayer(d, editor)
    editor.adoptCoveredLayers(d.nodeId)
  })
}
