import type { SceneGraph, SceneNode, NodeType } from './'
import { getWorldMatrix } from './coordinate'
import Matrix from './matrix'
import type { LayersAround } from './spatial'
import { childIdsTopFirst } from './stacking'

const CONTAINER_TYPES = new Set<NodeType>([
  'CANVAS',
  'FRAME',
  'GROUP',
  'SECTION',
  'COMPONENT',
  'COMPONENT_SET',
  'INSTANCE'
])
const OPAQUE_CONTAINER_TYPES = new Set<NodeType>(['COMPONENT', 'INSTANCE'])

function hasVisibleFillOrStroke(node: SceneNode): boolean {
  return node.fills.some((f) => f.visible) || node.strokes.some((s) => s.visible)
}

function isTopLevel(graph: SceneGraph, node: SceneNode): boolean {
  const parent = node.parentId ? graph.getNode(node.parentId) : undefined
  return parent?.type === 'CANVAS' || parent?.type === 'SECTION'
}

/**
 * An open container whose empty area still belongs to it, as in Figma: a top-level frame with auto
 * layout is selected, hovered, and dragged by its gaps and padding, while its children stay one
 * click away, with or without a fill. A plain top-level frame's empty area is background, and a
 * nested frame's empty area belongs to it only as a click target (see `frameChildAt`).
 */
function ownsItsEmptyArea(graph: SceneGraph, node: SceneNode): boolean {
  return node.type === 'FRAME' && node.layoutMode !== 'NONE' && isTopLevel(graph, node)
}

/** One hit test: the point, how it looks into layers, and what it already knows. */
interface Probe {
  graph: SceneGraph
  px: number
  py: number
  /** Look into components and instances rather than stopping at them. */
  deep: boolean
  /** Canvas units a leaf layer's box grows by, as Figma takes a click a few pixels outside. */
  pad: number
  /** Let the point through locked layers and everything inside them. */
  skipLocked: boolean
  /** Whether a layer or one of its ancestors is rotated or flipped, by id. */
  transformed: Map<string, boolean>
  /**
   * From the layer index on a large document: the only layers whose boxes can hold the point,
   * with their ancestors, and the moving containers to look into whole. Any other layer is
   * skipped without looking. Undefined looks everywhere.
   */
  under: LayersAround | undefined
}

function probe(
  graph: SceneGraph,
  px: number,
  py: number,
  scopeId: string,
  options: { deep?: boolean; pad?: number; skipLocked?: boolean } = {}
): Probe {
  const pad = options.pad ?? 0
  return {
    graph,
    px,
    py,
    deep: options.deep ?? false,
    pad,
    skipLocked: options.skipLocked ?? false,
    transformed: new Map(),
    under: graph.layerIndex.around(scopeId, px, py, pad)
  }
}

/** Whether the layer can be under the point at all, by the layer index when there is one. */
function mayHold(p: Probe, id: string): boolean {
  return p.under === undefined || p.under.layers.has(id)
}

/** The probe for a container's children: one that looks at all of them inside a moving one. */
function inside(p: Probe, container: SceneNode): Probe {
  return p.under?.moving.has(container.id) ? { ...p, under: undefined } : p
}

function isTransformed(p: Probe, node: SceneNode): boolean {
  const known = p.transformed.get(node.id)
  if (known !== undefined) return known
  const parent = node.parentId ? p.graph.getNode(node.parentId) : undefined
  const transformed =
    node.rotation !== 0 || node.flipX || node.flipY || (parent ? isTransformed(p, parent) : false)
  p.transformed.set(node.id, transformed)
  return transformed
}

/** Whether the point lies in the node's box, grown by `pad` canvas units on every side. */
function holds(p: Probe, node: SceneNode, pad = 0): boolean {
  const { graph, px, py } = p
  if (!isTransformed(p, node)) {
    const absolute = graph.getAbsolutePosition(node.id)
    return (
      px >= absolute.x - pad &&
      px <= absolute.x + node.width + pad &&
      py >= absolute.y - pad &&
      py <= absolute.y + node.height + pad
    )
  }
  const inverse = Matrix.invert(getWorldMatrix(node, graph))
  if (!inverse) return false
  const [x, y] = Matrix.mapPoints(inverse, [px, py])
  return x >= -pad && x <= node.width + pad && y >= -pad && y <= node.height + pad
}

/** A component or instance seen from outside: the point hits it as one layer. */
function hitClosedComponent(p: Probe, node: SceneNode): SceneNode | null {
  if (!holds(p, node)) return null
  if (topmostIn(p, node.id) || hasVisibleFillOrStroke(node)) return node
  return null
}

function hitOpenContainer(p: Probe, node: SceneNode): SceneNode | null {
  if (node.type === 'GROUP') {
    // A group fits its layers, so a padded click on one at its edge falls just outside it.
    if (!holds(p, node, p.pad)) return null
    const inside = topmostIn(p, node.id)
    if (inside) return p.deep ? inside : node
    return holds(p, node) ? node : null
  }

  const inside = topmostIn(p, node.id)
  if (inside) return node.locked ? node : inside
  if (holds(p, node) && (hasVisibleFillOrStroke(node) || ownsItsEmptyArea(p.graph, node)))
    return node
  return null
}

/**
 * The topmost layer under the point among a container's children. A clipping container lets
 * nothing outside its box through. Hidden layers and layers only the editor uses are skipped,
 * and with `skipLocked`, locked layers and everything inside them too, as Figma's canvas does
 * for clicks and hovers.
 */
function topmostIn(outer: Probe, parentId: string): SceneNode | null {
  const parent = outer.graph.getNode(parentId)
  if (!parent) return null
  if (parent.clipsContent && !holds(outer, parent)) return null
  const p = inside(outer, parent)

  for (const childId of childIdsTopFirst(parent)) {
    if (!mayHold(p, childId)) continue
    const child = p.graph.getNode(childId)
    if (!child || child.internalOnly || !child.visible || (p.skipLocked && child.locked)) continue
    if (!CONTAINER_TYPES.has(child.type)) {
      if (holds(p, child, p.pad)) return child
      continue
    }
    const hit =
      OPAQUE_CONTAINER_TYPES.has(child.type) && !p.deep
        ? hitClosedComponent(p, child)
        : hitOpenContainer(p, child)
    if (hit) return hit
  }
  return null
}

export function hitTest(
  graph: SceneGraph,
  px: number,
  py: number,
  scopeId?: string
): SceneNode | null {
  const scope = scopeId ?? graph.rootId
  return topmostIn(probe(graph, px, py, scope), scope)
}

export interface DeepHitOptions {
  /** Let the point through locked layers and their contents, as a click on Figma's canvas does. */
  skipLocked?: boolean
}

export function hitTestDeep(
  graph: SceneGraph,
  px: number,
  py: number,
  scopeId?: string,
  pad = 0,
  options: DeepHitOptions = {}
): SceneNode | null {
  const scope = scopeId ?? graph.rootId
  const p = probe(graph, px, py, scope, { deep: true, pad, skipLocked: options.skipLocked })
  return topmostIn(p, scope)
}

/**
 * A container a click looks into by itself, as in Figma: a top-level frame (on the page or in a
 * section) or a section that holds layers, and a component set.
 */
function opensByItself(graph: SceneGraph, node: SceneNode): boolean {
  if (node.type === 'COMPONENT_SET') return true
  if (node.childIds.length === 0) return false
  if (node.type === 'SECTION') return true
  return node.type === 'FRAME' && isTopLevel(graph, node)
}

/**
 * The topmost frame among a container's children whose bounds hold the point, filled or not: in
 * Figma a click on the empty area of a frame inside an open container, or of an empty frame on the
 * page or in a section, selects that frame, while a deep (⌘) click looks through it.
 */
function frameChildAt(outer: Probe, container: SceneNode): SceneNode | null {
  const p = inside(outer, container)
  const { graph } = p
  for (const childId of childIdsTopFirst(container)) {
    if (!mayHold(p, childId)) continue
    const child = graph.getNode(childId)
    if (!child || child.internalOnly || !child.visible || child.locked) continue
    if (child.type !== 'FRAME') continue
    // A board, such as a top-level frame in a section, keeps its empty area as background.
    if (opensByItself(graph, child) && !ownsItsEmptyArea(graph, child)) continue
    if (holds(p, child)) return child
  }
  return null
}

/**
 * The containers the selection opens: every ancestor of a selected layer inside the scope, and a
 * selected container itself, so a click inside it selects the layer under the point, as in Figma.
 * A selected group or boolean stays closed: clicking inside it keeps it selected.
 */
function openedBySelection(
  graph: SceneGraph,
  selectedIds: ReadonlySet<string>,
  scopeId: string
): Set<string> {
  const ancestors = new Set<string>()
  for (const id of selectedIds) {
    const node = graph.getNode(id)
    if (
      node &&
      node.childIds.length > 0 &&
      node.type !== 'GROUP' &&
      node.type !== 'BOOLEAN_OPERATION'
    )
      ancestors.add(id)
    let parentId = node?.parentId
    while (parentId && parentId !== scopeId && !ancestors.has(parentId)) {
      ancestors.add(parentId)
      parentId = graph.getNode(parentId)?.parentId
    }
  }
  return ancestors
}

/**
 * The layer a click selects, as in Figma. It walks from the scope down to the deepest layer under
 * the point and stops at the first layer that is not open. Top-level frames and sections with
 * layers and component sets are open, and so is every ancestor of the selection, so clicks reach
 * the siblings of selected layers. Where every layer under the point is open, a container opened
 * by the selection is selected, so is a top-level frame with auto layout, and a plain top-level
 * frame or a section is not. Locked layers are not selectable on the canvas: the click passes
 * through them and everything inside them to what lies below, as in Figma.
 */
export function hitTestSelectable(
  graph: SceneGraph,
  px: number,
  py: number,
  scopeId: string,
  selectedIds: ReadonlySet<string>,
  pad = 0
): SceneNode | null {
  const p = probe(graph, px, py, scopeId, { deep: true, pad, skipLocked: true })
  const deepest = topmostIn(p, scopeId)
  if (!deepest) {
    const scope = graph.getNode(scopeId)
    return scope ? frameChildAt(p, scope) : null
  }

  const chain: SceneNode[] = []
  for (let node: SceneNode | undefined = deepest; node && node.id !== scopeId;) {
    chain.unshift(node)
    node = node.parentId ? graph.getNode(node.parentId) : undefined
  }

  const opened = openedBySelection(graph, selectedIds, scopeId)

  for (const node of chain) {
    if (!opened.has(node.id) && !opensByItself(graph, node)) return node
  }
  const last = chain.at(-1)
  if (!last) return null
  const frame = frameChildAt(p, last)
  if (frame) return frame
  if (ownsItsEmptyArea(graph, last)) return last
  return opened.has(last.id) && !opensByItself(graph, last) ? last : null
}

/** Whether a click looks into this container rather than selecting it; see `hitTestSelectable`. */
export function isOpenContainer(graph: SceneGraph, nodeId: string): boolean {
  const node = graph.getNode(nodeId)
  return node !== undefined && opensByItself(graph, node)
}

/**
 * The innermost open container under the point when every layer there is open: a marquee starting
 * here selects that container's layers, as in Figma.
 */
export function hitTestOpenContainer(
  graph: SceneGraph,
  px: number,
  py: number,
  scopeId: string
): SceneNode | null {
  const deepest = topmostIn(
    probe(graph, px, py, scopeId, { deep: true, skipLocked: true }),
    scopeId
  )
  for (let node: SceneNode | undefined = deepest ?? undefined; node && node.id !== scopeId;) {
    if (!opensByItself(graph, node) || ownsItsEmptyArea(graph, node)) return null
    node = node.parentId ? graph.getNode(node.parentId) : undefined
  }
  return deepest
}

/** Whether the point lies inside the node's rotated and flipped bounds. */
export function isPointInNode(graph: SceneGraph, nodeId: string, px: number, py: number): boolean {
  const node = graph.getNode(nodeId)
  if (!node) return false
  // One layer: asking the index would cost more than looking.
  const p: Probe = {
    graph,
    px,
    py,
    deep: false,
    pad: 0,
    skipLocked: false,
    transformed: new Map(),
    under: undefined
  }
  return holds(p, node)
}

/** Which layers take a drop, and which are only looked through, as in Figma. */
interface DropRules {
  takes: (node: SceneNode) => boolean
  passThrough: ReadonlySet<NodeType>
}

const LAYER_TARGETS = new Set<NodeType>(['FRAME', 'SECTION', 'COMPONENT', 'INSTANCE'])
const COMPONENT_TARGETS = new Set<NodeType>(['FRAME', 'SECTION', 'INSTANCE'])

function dropRules(options: DropTargetOptions): DropRules {
  const { componentSetIds } = options
  if (!componentSetIds) {
    return {
      takes: (node) => LAYER_TARGETS.has(node.type),
      passThrough: new Set(['GROUP', 'COMPONENT_SET'])
    }
  }
  // Components never go into other components, and a set only takes back its own variants.
  return {
    takes: (node) =>
      COMPONENT_TARGETS.has(node.type) ||
      (node.type === 'COMPONENT_SET' && componentSetIds.has(node.id)),
    passThrough: new Set(['GROUP'])
  }
}

function dropTargetIn(
  outer: Probe,
  parent: SceneNode,
  excludeIds: ReadonlySet<string>,
  rules: DropRules
): SceneNode | null {
  // A clipped-away part of a child is not under the cursor.
  if (parent.type !== 'CANVAS' && parent.clipsContent && !holds(outer, parent)) return null
  const p = inside(outer, parent)

  for (const childId of childIdsTopFirst(parent)) {
    if (excludeIds.has(childId) || !mayHold(p, childId)) continue
    const child = p.graph.getNode(childId)
    if (!child || child.internalOnly || !child.visible || child.locked) continue
    const target = rules.takes(child)
    if (!target && !rules.passThrough.has(child.type)) continue

    const deeper = dropTargetIn(p, child, excludeIds, rules)
    if (deeper) return deeper
    if (target && holds(p, child)) return child
  }

  return null
}

export interface DropTargetOptions {
  /**
   * Set when the dropped layers are all main components: the component sets they come from.
   * Components then go only into frames, sections, instances, and those sets.
   */
  componentSetIds?: ReadonlySet<string>
}

/**
 * The topmost unlocked frame, section, component, or instance under the point, in its rotated
 * shape and inside its clipping ancestors. Groups and component sets are looked through but never
 * returned, except that a set takes dropped components; locked layers and their contents are
 * skipped.
 */
export function hitTestDropTarget(
  graph: SceneGraph,
  px: number,
  py: number,
  excludeIds: ReadonlySet<string>,
  scopeId?: string,
  options: DropTargetOptions = {}
): SceneNode | null {
  const scope = graph.getNode(scopeId ?? graph.rootId)
  if (!scope) return null
  return dropTargetIn(probe(graph, px, py, scope.id), scope, excludeIds, dropRules(options))
}
