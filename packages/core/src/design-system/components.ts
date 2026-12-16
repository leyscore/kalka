import { isEqual } from 'es-toolkit/predicate'

import {
  INSTANCE_OVERRIDE_FIELDS,
  recordInstanceOverride,
  type SceneGraph,
  type SceneNode
} from '@kalka/scene-graph'

/** The kinds of element a site's components are made from. */
export type ComponentKind = 'button' | 'input' | 'card'

const INPUT_TAGS = new Set(['input', 'textarea', 'select'])
const CONTAINER_TYPES = new Set(['FRAME', 'COMPONENT', 'INSTANCE'])

/** A button is a short, padded box around a label: wider than tall and no taller than this. */
const MAX_BUTTON_HEIGHT = 72
const MIN_CARD_WIDTH = 140
/** How deep a signature describes a layer's contents. */
const SIGNATURE_DEPTH = 4

function hasVisiblePaint(node: SceneNode): boolean {
  return (
    node.fills.some((fill) => fill.visible && fill.opacity > 0) ||
    node.strokes.some((stroke) => stroke.visible && stroke.opacity > 0)
  )
}

function hasShadow(node: SceneNode): boolean {
  return node.effects.some((effect) => effect.visible && effect.type === 'DROP_SHADOW')
}

function textCount(graph: SceneGraph, node: SceneNode): number {
  let count = node.type === 'TEXT' ? 1 : 0
  for (const child of graph.getChildren(node.id)) count += textCount(graph, child)
  return count
}

/**
 * What kind of reusable element a layer of an imported site is, if any: a button (a short padded
 * box with a label, often an `<a>` or `<button>`), a form field, or a card (a box with a
 * surface, holding several things).
 */
export function componentKind(graph: SceneGraph, node: SceneNode): ComponentKind | null {
  if (node.type !== 'FRAME' || !node.visible) return null
  const tag = node.htmlTag ?? ''
  if (INPUT_TAGS.has(tag)) return 'input'
  const texts = textCount(graph, node)
  const children = node.childIds.length
  const boxed = hasVisiblePaint(node) || hasShadow(node)
  const isButtonShape =
    texts >= 1 &&
    texts <= 2 &&
    node.height <= MAX_BUTTON_HEIGHT &&
    node.width >= node.height &&
    (node.paddingLeft > 0 || node.paddingRight > 0)
  if (isButtonShape && boxed) return 'button'
  if (
    boxed &&
    children >= 2 &&
    texts >= 1 &&
    node.width >= MIN_CARD_WIDTH &&
    (node.cornerRadius > 0 || hasShadow(node) || node.strokes.length > 0)
  )
    return 'card'
  return null
}

function shape(graph: SceneGraph, node: SceneNode, depth: number): string {
  if (depth === 0 || node.childIds.length === 0) return node.type
  const children = graph.getChildren(node.id).map((child) => shape(graph, child, depth - 1))
  return `${node.type}(${children.join(',')})`
}

/**
 * What makes two layers copies of one element: the same tag and classes, the same tree of layer
 * types inside, and the same look where it differs between variants (fill and radius).
 */
export function componentSignature(graph: SceneGraph, node: SceneNode): string {
  const classes = node.htmlClasses.toSorted().join('.')
  const fill = node.fills.find((paint) => paint.visible && paint.type === 'SOLID')
  const look = fill
    ? `${fill.color.r.toFixed(2)},${fill.color.g.toFixed(2)},${fill.color.b.toFixed(2)}`
    : '-'
  return [
    node.htmlTag ?? '',
    classes,
    look,
    Math.round(node.cornerRadius),
    // A component and the frames it was made from differ only in their own type.
    graph
      .getChildren(node.id)
      .map((child) => shape(graph, child, SIGNATURE_DEPTH - 1))
      .join(',')
  ].join('|')
}

/** Whether two layers have the same tree of layer types, so one can stand in for the other. */
export function sameStructure(graph: SceneGraph, a: SceneNode, b: SceneNode): boolean {
  // The roots differ in type by design: a frame stands in for its component as an instance.
  const inside = (node: SceneNode) =>
    graph.getChildren(node.id).map((child) => shape(graph, child, Number.POSITIVE_INFINITY))
  return isEqual(inside(a), inside(b))
}

/** Fields an instance takes from the layer it replaces, which place it where that layer was. */
const PLACEMENT_FIELDS = [
  'x',
  'y',
  'rotation',
  'layoutPositioning',
  'layoutGrow',
  'layoutAlignSelf',
  'horizontalConstraint',
  'verticalConstraint',
  'name'
] as const satisfies ReadonlyArray<keyof SceneNode>

/** Fields an instance layer keeps as overrides where the replaced layer differs from the component. */
const OVERRIDE_FIELDS: ReadonlyArray<string> = INSTANCE_OVERRIDE_FIELDS

function copyDifferences(graph: SceneGraph, from: SceneNode, to: SceneNode, isRoot: boolean): void {
  const changes: Record<string, unknown> = {}
  for (const field of OVERRIDE_FIELDS) {
    const value = Reflect.get(from, field)
    if (!isEqual(value, Reflect.get(to, field))) changes[field] = structuredClone(value)
  }
  if (isRoot) {
    for (const field of PLACEMENT_FIELDS) changes[field] = structuredClone(Reflect.get(from, field))
    changes.width = from.width
    changes.height = from.height
  }
  const fields = Object.keys(changes)
  if (fields.length === 0) return
  graph.updateNode(to.id, changes)
  recordInstanceOverride(graph, to.id, fields)
}

function copyTreeDifferences(graph: SceneGraph, from: SceneNode, to: SceneNode, isRoot: boolean) {
  copyDifferences(graph, from, to, isRoot)
  const fromChildren = graph.getChildren(from.id)
  const toChildren = graph.getChildren(to.id)
  for (let index = 0; index < Math.min(fromChildren.length, toChildren.length); index++) {
    copyTreeDifferences(graph, fromChildren[index], toChildren[index], false)
  }
}

/**
 * Puts an instance of `componentId` where a layer is, looking as the layer did: what differs from
 * the component, such as a button's label, becomes the instance's overrides. The layer must have
 * the component's structure; returns the instance, or null when it cannot stand in.
 */
export function replaceWithInstance(
  graph: SceneGraph,
  nodeId: string,
  componentId: string
): SceneNode | null {
  const node = graph.getNode(nodeId)
  const component = graph.getNode(componentId)
  const parentId = node?.parentId
  if (!node || !parentId || component?.type !== 'COMPONENT') return null
  if (!CONTAINER_TYPES.has(node.type) || !sameStructure(graph, node, component)) return null
  const parent = graph.getNode(parentId)
  if (!parent) return null
  const index = parent.childIds.indexOf(node.id)
  const instance = graph.createInstance(componentId, parentId, { x: node.x, y: node.y })
  if (!instance) return null
  copyTreeDifferences(graph, node, instance, true)
  graph.deleteNode(node.id)
  if (index !== -1) graph.insertChildAt(instance.id, parentId, index)
  return graph.getNode(instance.id) ?? null
}
