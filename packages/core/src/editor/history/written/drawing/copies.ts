import { groupBy, isEqual, omit, pick } from 'es-toolkit'

import {
  fitEnclosingGroups,
  getNodeLocalMatrix,
  scaleNodeChanges,
  type SceneGraph,
  type SceneNode
} from '@kalka/scene-graph'
import Matrix from '@kalka/scene-graph/matrix'
import type { Vector } from '@kalka/scene-graph/primitives'

import type { DrawingBefore } from './index'
import { isRedrawn } from './outline'

const PLACED = ['x', 'y', 'width', 'height', 'slant'] as const

/** What tells a layer from the others that show the same element. */
const OWN_FIELDS = [
  'id',
  'parentId',
  'childIds',
  'name',
  'writtenElement',
  'source',
  'rotation',
  'flipX',
  'flipY',
  'x',
  'y'
] as const

/** What the size of a shape is told by. */
const SHAPE_FIELDS = ['width', 'height', 'vectorNetwork', 'fillGeometry', 'strokeGeometry'] as const

function changedFields(was: SceneNode, now: SceneNode): (keyof SceneNode)[] {
  const keys = Object.keys(omit(now, OWN_FIELDS)) as (keyof SceneNode)[]
  return keys.filter((key) => was[key] !== now[key] && !isEqual(was[key], now[key]))
}

/** How much larger one layer shows an element than another does. */
function growthOf(from: SceneNode, to: SceneNode): number {
  const growth =
    from.type === 'TEXT'
      ? to.fontSize / from.fontSize
      : Math.max(to.width, to.height) / Math.max(from.width, from.height)
  return Number.isFinite(growth) && growth > 0 ? growth : 1
}

/** Where the middle of a layer is in what holds `parent`, or in its own parent without one. */
function middleOf(layer: SceneNode, parent?: SceneNode): Vector {
  const { width, height } = layer
  const middle = Matrix.mapPoint(getNodeLocalMatrix(layer), { x: width / 2, y: height / 2 })
  return parent ? Matrix.mapPoint(getNodeLocalMatrix(parent), middle) : middle
}

interface Following {
  graph: SceneGraph
  before: DrawingBefore
  tagOf: (element: number) => string | undefined
  /** Told of each layer about to change, with what it had. */
  note: (layer: SceneNode, was: Partial<SceneNode>) => void
}

/**
 * Has every layer that shows an element follow an edit of one of them in the SVG `root`, as the
 * drawing does: the code has a shape that `<use>` repeats only once.
 */
export function followCopies(artboardId: string, root: SceneNode, following: Following): void {
  const { graph, before } = following
  const edited = [...before.layers].flatMap(([id, was]) => {
    const now = graph.getNode(id)
    if (id === root.id || was.writtenElement === null || now === was) return []
    return [{ element: was.writtenElement, was, now }]
  })
  if (edited.length === 0) return
  const layers = groupBy(
    graph.flattenTree(artboardId).map(({ node }) => node),
    ({ writtenElement }) => writtenElement ?? -1
  )
  for (const { element, was, now } of edited) {
    const copies = (layers[element] ?? []).filter((layer) => layer.id !== was.id)
    if (copies.length === 0) continue
    if (now?.writtenElement === element)
      for (const copy of copies) follow(following, was, now, copy)
  }
}

/** Puts what an edit of `now` changed in another layer of its element. */
function follow(
  { graph, before, tagOf, note }: Following,
  was: SceneNode,
  now: SceneNode,
  copy: SceneNode
): void {
  const parentOf = ({ parentId }: SceneNode) => graph.getNode(parentId ?? '')
  const isInUse = (layer: SceneNode): boolean => {
    const parent = parentOf(layer)
    if (!parent || parent.written) return false
    return (
      (parent.writtenElement !== null && tagOf(parent.writtenElement) === 'use') || isInUse(parent)
    )
  }
  // A `<use>` that is moved or resized leaves what it draws alone, unlike new points.
  const isShaped = !isInUse(now) || isRedrawn(was, now)
  const fields = changedFields(was, now).filter(
    (field) => isShaped || !SHAPE_FIELDS.some((name) => name === field)
  )
  const growth = growthOf(was, copy)
  const patch: Partial<SceneNode> = pick(
    { ...now, ...scaleNodeChanges(now, growth, false) },
    fields
  )
  if (isShaped) {
    const [from, to] = [before.layers.get(now.parentId ?? ''), parentOf(now)]
    const isGroupMoved = isInUse(now) && from && to
    const start = middleOf(was, isGroupMoved ? from : undefined)
    const end = middleOf(now, isGroupMoved ? to : undefined)
    const turned = was.rotation + (isGroupMoved ? from.rotation : 0)
    // The `<use>` of the copy can turn what it draws, and so which way an edit moves it.
    const turn = Matrix.rotated(((copy.rotation - turned) * Math.PI) / 180)
    const move = Matrix.mapPoint(turn, {
      x: (end.x - start.x) * growth,
      y: (end.y - start.y) * growth
    })
    const middle = middleOf(copy)
    const { width = copy.width, height = copy.height } = patch
    patch.x = middle.x + move.x - width / 2
    patch.y = middle.y + move.y - height / 2
    if (now.rotation !== was.rotation) patch.rotation = copy.rotation + now.rotation - was.rotation
  }
  const isSame = (Object.keys(patch) as (keyof SceneNode)[]).every((field) =>
    isEqual(patch[field], copy[field])
  )
  if (isSame) return
  note(copy, pick(copy, Object.keys(patch) as (keyof SceneNode)[]))
  for (let group = parentOf(copy); group?.type === 'GROUP'; group = parentOf(group))
    for (const layer of [group, ...graph.getChildren(group.id)]) note(layer, pick(layer, PLACED))
  graph.updateNode(copy.id, patch)
  if (isShaped && copy.parentId) fitEnclosingGroups(graph, [copy.parentId])
}
