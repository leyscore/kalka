import type { SceneGraph, SceneNode } from '@kalka/scene-graph'
import type { Rect, Vector } from '@kalka/scene-graph/primitives'

import { PageIndex } from '#core/canvas/page-index'
import type { RotationPreview } from '#core/geometry'
import { createSceneGeometry } from '#core/geometry'

import { hasFrameTitle, type LabelKind } from './layout'

/** The part of a page in view. */
export interface LabelViewport {
  x: number
  y: number
  w: number
  h: number
}

/** A layer with a label; `nested` for a section inside another, whose title is drawn inside it. */
export interface LabelledLayer {
  nodeId: string
  nested: boolean
}

/** A labelled layer in view, with where its own corner is on the page. */
interface PlacedLabel {
  node: SceneNode
  absX: number
  absY: number
}

/** Where a labelled layer is on the page: the upright box around it, and its own corner. */
interface Place {
  box: Rect
  corner: Vector
}

/** A page's labelled layers, each kind in the order it draws, and all its component sets. */
type PageLabels = Record<LabelKind | 'componentSet', LabelledLayer[]>

const noLabels = (): PageLabels => ({ section: [], component: [], frame: [], componentSet: [] })

/** What a layer inside a component or a frame is part of; its own name is not shown. */
const NAMES_COMPONENTS = new Set<SceneNode['type']>(['CANVAS', 'SECTION', 'COMPONENT_SET'])

/** The fields whose edit can give a layer a label or take it away; the icon is plugin data. */
const LABEL_FIELDS = ['type', 'visible', 'pluginData'] satisfies (keyof SceneNode)[]

function findLabels(graph: SceneGraph, pageId: string): PageLabels {
  const labels = noLabels()
  // The labelled layers and what holds them: nothing else below a section or a page needs a look.
  const paths = new Set<string>()
  for (const { id } of graph.nodesOfType('SECTION', 'COMPONENT', 'COMPONENT_SET'))
    graph.closest(id, (node) => {
      if (paths.has(node.id)) return true
      paths.add(node.id)
      return false
    })
  const visit = (parent: SceneNode, nested: boolean) => {
    // Frames are titled on a page and in a section; without a page, every page of the document.
    const looksAtAll =
      parent.type === 'CANVAS' || parent.type === 'SECTION' || parent.id === graph.rootId
    for (const nodeId of parent.childIds) {
      if (!looksAtAll && !paths.has(nodeId)) continue
      const node = graph.getNode(nodeId)
      if (!node?.visible) continue
      const { type } = node
      if (type === 'SECTION') labels.section.push({ nodeId, nested })
      if (type === 'COMPONENT_SET') labels.componentSet.push({ nodeId, nested: false })
      const component = type === 'COMPONENT' || type === 'COMPONENT_SET'
      if (component && NAMES_COMPONENTS.has(parent.type))
        labels.component.push({ nodeId, nested: false })
      if (hasFrameTitle(node, parent.type)) labels.frame.push({ nodeId, nested: false })
      if (paths.has(nodeId) || type === 'CANVAS') visit(node, nested || type === 'SECTION')
    }
  }
  const page = graph.getNode(pageId)
  if (page) visit(page, false)
  return labels
}

/**
 * The page's sections, components, component sets and titled frames. They are found by walking
 * to them once and again only after an edit that adds, removes, moves, hides or retypes a
 * layer, so moving or editing layers costs nothing here.
 */
export class LabelCache {
  private readonly index = new PageIndex<PageLabels>({
    build: findLabels,
    affects: (change) =>
      change.kind === 'structure' || LABEL_FIELDS.some((field) => field in change.changes)
  })
  private labels = noLabels()
  private readonly places = new Places()

  /** Reads the labels of `pageId`, walking it again only if an edit since could change them. */
  update(graph: SceneGraph, pageId: string | null): void {
    this.labels = this.index.get(graph, pageId ?? graph.rootId)
    this.places.follow(graph)
  }

  invalidate(): void {
    this.index.invalidate()
    this.labels = noLabels()
  }

  /** Stops following the graph; the labels last read stay. */
  dispose(): void {
    this.index.dispose()
    this.places.dispose()
  }

  /** The layers with a label of `kind`, only those in view when given a viewport. */
  layers(
    kind: LabelKind,
    graph: SceneGraph,
    viewport?: LabelViewport,
    preview?: RotationPreview | null
  ): readonly LabelledLayer[] {
    const all = this.labels[kind]
    return viewport ? this.inView(graph, all, viewport, preview).map(({ layer }) => layer) : all
  }

  getSections(
    graph: SceneGraph,
    viewport: LabelViewport,
    preview?: RotationPreview | null
  ): (PlacedLabel & { nested: boolean })[] {
    return this.inView(graph, this.labels.section, viewport, preview).map(
      ({ layer, ...label }) => ({
        ...label,
        nested: layer.nested
      })
    )
  }

  /** Components' names never go inside them, which `inside` tells whoever draws them. */
  getComponents(
    graph: SceneGraph,
    viewport: LabelViewport,
    preview?: RotationPreview | null
  ): (PlacedLabel & { inside: boolean })[] {
    return this.inView(graph, this.labels.component, viewport, preview).map(
      ({ layer: _layer, ...label }) => ({ ...label, inside: false })
    )
  }

  getFrames(
    graph: SceneGraph,
    viewport: LabelViewport,
    preview?: RotationPreview | null
  ): PlacedLabel[] {
    return this.inView(graph, this.labels.frame, viewport, preview)
  }

  getAllFrames(): readonly LabelledLayer[] {
    return this.labels.frame
  }

  /** Every visible component set on the page, wherever it is nested. */
  getAllComponentSets(): readonly LabelledLayer[] {
    return this.labels.componentSet
  }

  private inView(
    graph: SceneGraph,
    layers: readonly LabelledLayer[],
    { x, y, w, h }: LabelViewport,
    preview?: RotationPreview | null
  ): (PlacedLabel & { layer: LabelledLayer })[] {
    const placeOf = this.places.reader(graph, preview)
    return layers.flatMap((layer) => {
      const place = placeOf(layer.nodeId)
      if (!place) return []
      const { box, corner } = place
      const seen =
        box.x <= x + w && box.x + box.width >= x && box.y <= y + h && box.y + box.height >= y
      const node = seen ? graph.getNode(layer.nodeId) : undefined
      return node ? [{ layer, node, absX: corner.x, absY: corner.y }] : []
    })
  }
}

/**
 * Where the labelled layers of a graph are, kept until they move or what holds them does. Reckoned
 * from the layers on each frame, the places of a few thousand artboards took a third of a pan.
 */
class Places {
  private graph: SceneGraph | null = null
  private unwatch: (() => void) | null = null
  private readonly known = new Map<string, Place>()
  /** The layers around the known ones, whose own moves take those along. */
  private readonly holders = new Set<string>()

  follow(graph: SceneGraph): void {
    if (graph === this.graph) return
    this.dispose()
    this.graph = graph
    this.unwatch = graph.layerIndex.watch((id) => {
      if (id === null || this.holders.has(id)) this.clear()
      else this.known.delete(id)
    })
  }

  dispose(): void {
    this.unwatch?.()
    this.unwatch = null
    this.graph = null
    this.clear()
  }

  /** Reads places for one drawing; those of a graph not followed, or as a preview turns them, anew. */
  reader(graph: SceneGraph, preview?: RotationPreview | null): (id: string) => Place | undefined {
    const geometry = createSceneGeometry(graph, preview)
    const keeps = graph === this.graph && !preview
    return (id) => {
      const known = keeps ? this.known.get(id) : undefined
      if (known) return known
      const node = graph.getNode(id)
      if (!node) return undefined
      const place = { box: geometry.bounds(node), corner: geometry.toWorld(node, { x: 0, y: 0 }) }
      if (keeps) this.keep(node, place, graph)
      return place
    }
  }

  private keep(node: SceneNode, place: Place, graph: SceneGraph): void {
    this.known.set(node.id, place)
    if (!node.parentId) return
    graph.closest(node.parentId, ({ id }) => {
      if (this.holders.has(id)) return true
      this.holders.add(id)
      return false
    })
  }

  private clear(): void {
    this.known.clear()
    this.holders.clear()
  }
}
