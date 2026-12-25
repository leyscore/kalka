import type { SceneGraph, SceneNode, Vector } from './'
import { getWorldMatrix, type LayerReader } from './coordinate'
import { paintsBackgroundPicture } from './css-model/from-css'
import { drawnLayers } from './drawn-shifts'
import Matrix from './matrix'
import { isShownOnCanvas } from './opened'
import { childIdsTopFirst } from './stacking'
import { parentOf } from './tree'

/**
 * Finds the layer at a point of the canvas, as Figma does for clicks, hovers and drops. A click
 * doesn't take the first layer it meets: most containers are selected as a whole, and some, said
 * to be open here, let it through to what they hold.
 */

function isOnBoard(graph: SceneGraph, node: SceneNode): boolean {
  const parent = parentOf(graph, node)
  return parent?.type === 'CANVAS' || parent?.type === 'SECTION'
}

/** Containers that clicks always go through: boards and sections, unless empty, and sets. */
function isOpen(graph: SceneGraph, node: SceneNode): boolean {
  if (node.type === 'COMPONENT_SET') return true
  const isBoard = node.type === 'SECTION' || (node.type === 'FRAME' && isOnBoard(graph, node))
  return isBoard && node.childIds.length > 0
}

/**
 * Whether the space between a board's layers is the board's, rather than the background's. It is
 * with auto layout, where that space is its gaps and its padding.
 */
function ownsItsGaps(graph: SceneGraph, node: SceneNode): boolean {
  return node.type === 'FRAME' && node.layoutMode !== 'NONE' && isOnBoard(graph, node)
}

function isPainted({ fills, strokes, style }: SceneNode): boolean {
  if ([...fills, ...strokes].some(({ visible }) => visible)) return true
  return paintsBackgroundPicture(style)
}

/** How a click looks for a layer. */
interface ClickOptions {
  /** The layer whose layers are looked through; the whole document when it is left out. */
  scopeId?: string
  /**
   * How far outside its box a layer without layers is still found, in canvas units, as Figma takes
   * clicks just outside a shape.
   */
  pad?: number
}

interface DeepClickOptions extends ClickOptions {
  /** Finds what is under locked layers rather than them, as clicks on the canvas do. */
  skipLocked?: boolean
}

interface ProbeOptions extends Pick<DeepClickOptions, 'pad' | 'skipLocked'> {
  /** Goes into components and instances, which are otherwise found as a whole. */
  isDeep?: boolean
}

/** Looks for layers at one point. */
class Probe {
  private readonly transformed = new Map<string, boolean>()
  private readonly drawn: LayerReader
  /** In a large document, which layers can be there at all, as the spatial index tells. */
  private near: ReturnType<SceneGraph['layerIndex']['around']>

  constructor(
    private readonly graph: SceneGraph,
    private readonly point: Vector,
    private readonly options: ProbeOptions = {}
  ) {
    this.drawn = drawnLayers(graph)
  }

  /** Has the index narrow the search inside `scopeId`. */
  within(scopeId: string): this {
    this.near = this.graph.layerIndex.around(
      scopeId,
      this.point.x,
      this.point.y,
      this.options.pad ?? 0
    )
    return this
  }

  /** Whether the point is in a layer's box, or less than `pad` away from it. */
  isOn(node: SceneNode, pad = 0): boolean {
    let { x, y } = this.point
    if (this.isTransformed(node)) {
      const toLayer = Matrix.invert(getWorldMatrix(node, this.drawn))
      if (!toLayer) return false
      ;[x, y] = Matrix.mapPoints(toLayer, [x, y])
    } else {
      const corner = this.graph.getAbsolutePosition(node.id)
      // Compared with the box's own edges: subtracting the corner first would round differently.
      return isBetween(x, corner.x, node.width, pad) && isBetween(y, corner.y, node.height, pad)
    }
    return isBetween(x, 0, node.width, pad) && isBetween(y, 0, node.height, pad)
  }

  /** The layer on top at the point among those that `parent` holds, however deep. */
  topmostIn(parent: SceneNode): SceneNode | null {
    if (parent.clipsContent && !this.isOn(parent)) return null
    return this.firstIn(parent, (layer) => {
      if (this.options.skipLocked && layer.locked) return null
      return this.hit(layer)
    })
  }

  /**
   * What `find` gives for the topmost of a parent's layers that it gives something for. Hidden
   * layers and the editor's own are left out.
   */
  firstIn(parent: SceneNode, find: (layer: SceneNode) => SceneNode | null): SceneNode | null {
    const { near } = this
    // The index doesn't have the layers inside one that is still moving.
    if (near?.moving.has(parent.id)) this.near = undefined
    let found: SceneNode | null = null
    for (const id of childIdsTopFirst(parent)) {
      const layer = this.near?.layers.has(id) === false ? undefined : this.graph.getNode(id)
      if (layer && isShownOnCanvas(this.graph, layer) && !layer.internalOnly) found = find(layer)
      if (found) break
    }
    this.near = near
    return found
  }

  /** What a point on a layer finds: the layer, one inside it, or nothing. */
  private hit(layer: SceneNode): SceneNode | null {
    const { isDeep = false, pad = 0 } = this.options
    switch (layer.type) {
      case 'COMPONENT':
      case 'INSTANCE': {
        if (isDeep) return this.hitFrame(layer)
        const isHit = this.isOn(layer) && (this.topmostIn(layer) !== null || isPainted(layer))
        return isHit ? layer : null
      }
      case 'GROUP': {
        // A group is as large as its layers, so a point near one of them can be just outside it.
        if (!this.isOn(layer, pad)) return null
        const inside = this.topmostIn(layer)
        if (inside) return isDeep ? inside : layer
        return this.isOn(layer) ? layer : null
      }
      case 'CANVAS':
      case 'FRAME':
      case 'SECTION':
      case 'COMPONENT_SET':
        return this.hitFrame(layer)
      default:
        return this.isOn(layer, pad) ? layer : null
    }
  }

  private hitFrame(frame: SceneNode): SceneNode | null {
    const inside = this.topmostIn(frame)
    if (inside) return frame.locked ? frame : inside
    const hasSurface = isPainted(frame) || ownsItsGaps(this.graph, frame)
    return hasSurface && this.isOn(frame) ? frame : null
  }

  /** Whether a layer, or one around it, is rotated, flipped or drawn away from its place. */
  private isTransformed(node: SceneNode): boolean {
    let isTransformed = this.transformed.get(node.id)
    if (isTransformed === undefined) {
      const parent = parentOf(this.graph, node)
      isTransformed =
        node.rotation !== 0 ||
        node.flipX ||
        node.flipY ||
        this.drawn.shiftOf?.(node.id) !== undefined ||
        (!!parent && this.isTransformed(parent))
      this.transformed.set(node.id, isTransformed)
    }
    return isTransformed
  }
}

function isBetween(value: number, start: number, length: number, pad: number): boolean {
  return value >= start - pad && value <= start + length + pad
}

/** The layer that a point shows. */
export function hitTest(graph: SceneGraph, point: Vector, scopeId = graph.rootId) {
  const scope = graph.getNode(scopeId)
  return scope ? new Probe(graph, point).within(scopeId).topmostIn(scope) : null
}

/** The same, going into components and instances too. */
export function hitTestDeep(
  graph: SceneGraph,
  point: Vector,
  { scopeId = graph.rootId, ...how }: DeepClickOptions = {}
) {
  const scope = graph.getNode(scopeId)
  if (!scope) return null
  return new Probe(graph, point, { ...how, isDeep: true }).within(scopeId).topmostIn(scope)
}

/** The layers from the one in the scope that holds `deepest` down to `deepest`. */
function pathTo(graph: SceneGraph, deepest: SceneNode, scopeId: string): SceneNode[] {
  const path: SceneNode[] = []
  let node: SceneNode | undefined = deepest
  while (node && node.id !== scopeId) {
    path.push(node)
    node = parentOf(graph, node)
  }
  return path.reverse()
}

/**
 * What the selection opens: the containers around each selected layer, so that a click reaches the
 * layers beside it, and the selected containers, so that a click goes into them. A selected group
 * or boolean shape stays closed.
 */
function openedBySelection(graph: SceneGraph, scopeId: string, selection: Iterable<string>) {
  const opened = new Set<string>()
  for (const id of selection) {
    const selected = graph.getNode(id)
    if (!selected) continue
    const isClosed = selected.type === 'GROUP' || selected.type === 'BOOLEAN_OPERATION'
    if (selected.childIds.length > 0 && !isClosed) opened.add(id)
    let around = parentOf(graph, selected)
    while (around && around.id !== scopeId && !opened.has(around.id)) {
      opened.add(around.id)
      around = parentOf(graph, around)
    }
  }
  return opened
}

/**
 * The frame at the point among those right inside a container, painted or not. An empty frame can
 * be clicked, though only a click finds it, and a hit test looks through it.
 */
function frameAt(graph: SceneGraph, probe: Probe, container: SceneNode): SceneNode | null {
  return probe.firstIn(container, (layer) => {
    if (layer.type !== 'FRAME' || layer.locked) return null
    // What is empty in a board is the background, and a click there selects nothing.
    if (isOpen(graph, layer) && !ownsItsGaps(graph, layer)) return null
    return probe.isOn(layer) ? layer : null
  })
}

/**
 * The layer that a click selects: from the scope down to the point, the first one that is not
 * open, by itself or by the selection. If all are, the click is on what is empty in the last,
 * which is selected if a person could mean it: not a plain board, nor a section. Clicks go
 * through locked layers.
 */
export function hitTestSelectable(
  graph: SceneGraph,
  point: Vector,
  selection: Iterable<string>,
  { scopeId = graph.rootId, pad }: ClickOptions = {}
) {
  const scope = graph.getNode(scopeId)
  if (!scope) return null
  const probe = new Probe(graph, point, { isDeep: true, pad, skipLocked: true }).within(scopeId)
  const deepest = probe.topmostIn(scope)
  if (!deepest) return frameAt(graph, probe, scope)

  const opened = openedBySelection(graph, scopeId, selection)
  const path = pathTo(graph, deepest, scopeId)
  const closed = path.find((layer) => !opened.has(layer.id) && !isOpen(graph, layer))
  if (closed) return closed
  const frame = frameAt(graph, probe, deepest)
  if (frame) return frame
  return ownsItsGaps(graph, deepest) || !isOpen(graph, deepest) ? deepest : null
}

/** Whether a click goes into this container whatever is selected. */
export function isOpenContainer(graph: SceneGraph, nodeId: string): boolean {
  const node = graph.getNode(nodeId)
  return node !== undefined && isOpen(graph, node)
}

/**
 * The container whose layers a marquee started here selects: the last one at the point, when a
 * click there would select nothing.
 */
export function hitTestOpenContainer(graph: SceneGraph, point: Vector, scopeId: string) {
  const deepest = hitTestDeep(graph, point, { scopeId, skipLocked: true })
  if (!deepest) return null
  const isBackground = pathTo(graph, deepest, scopeId).every(
    (layer) => isOpen(graph, layer) && !ownsItsGaps(graph, layer)
  )
  return isBackground ? deepest : null
}

/** Whether a point is in a layer's box, turned as the layer is. */
export function isPointInNode(graph: SceneGraph, nodeId: string, point: Vector): boolean {
  const node = graph.getNode(nodeId)
  // The index is no help for a single layer, whose box it would have to look up all the same.
  return node !== undefined && new Probe(graph, point).isOn(node)
}

export interface DropTargetOptions extends Pick<ClickOptions, 'scopeId'> {
  /** The layers dropped, which can't go into themselves. */
  excludeIds?: ReadonlySet<string>
  /**
   * For a drop of nothing but main components, the sets that they are in. A component can't go
   * into another, and a set only takes back what comes from it.
   */
  componentSetIds?: ReadonlySet<string>
}

/** Whether layers can be dropped in a container, or else in what it holds. */
function dropRole(
  { id, type }: SceneNode,
  { componentSetIds }: DropTargetOptions
): 'takes' | 'opens' | 'refuses' {
  switch (type) {
    case 'FRAME':
    case 'SECTION':
    case 'INSTANCE':
      return 'takes'
    case 'GROUP':
      return 'opens'
    case 'COMPONENT':
      return componentSetIds ? 'refuses' : 'takes'
    case 'COMPONENT_SET':
      if (!componentSetIds) return 'opens'
      return componentSetIds.has(id) ? 'takes' : 'refuses'
    default:
      return 'refuses'
  }
}

/** The container that takes layers dropped at a point. */
export function hitTestDropTarget(
  graph: SceneGraph,
  point: Vector,
  options: DropTargetOptions = {}
) {
  const { scopeId = graph.rootId, excludeIds } = options
  const probe = new Probe(graph, point).within(scopeId)
  const targetIn = (parent: SceneNode): SceneNode | null => {
    if (parent.type !== 'CANVAS' && parent.clipsContent && !probe.isOn(parent)) return null
    return probe.firstIn(parent, (layer) => {
      const role = dropRole(layer, options)
      if (role === 'refuses' || layer.locked || excludeIds?.has(layer.id)) return null
      return targetIn(layer) ?? (role === 'takes' && probe.isOn(layer) ? layer : null)
    })
  }
  const scope = graph.getNode(scopeId)
  return scope ? targetIn(scope) : null
}
