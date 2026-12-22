import { SceneGraph, type SceneNode } from '@kalka/scene-graph'
import { colorToFillFromCSS, pickStyle } from '@kalka/scene-graph/css-model'

import type { DesignDocument, DesignNode, DesignStyleDeclaration } from '../types'
import { authoredOverrides } from './authored'
import { readElementStyle } from './image'
import { LayerBuilder, type DrawingReader } from './layer-builder'

export type { ImageSourceResolver } from './image'
export type { DrawingReader } from './layer-builder'

/** A place in an existing document for the artboard of an imported page. */
export interface ArtboardTarget {
  graph: SceneGraph
  pageId: string
  x?: number
  y?: number
  /** As tall as the page's content when left out. */
  height?: number
}
import { fillWindow } from './unmeasured'

export interface ToSceneGraphOptions {
  /** Names the page of the new graph. */
  pageName?: string
  /** Names the artboard that a measured page becomes, instead of `Desktop`. */
  artboardName?: string
  /** How wide the window is that a page no browser measured fills. */
  windowWidth?: number
  /** Adds a measured page to this document. Without it, the import makes a graph of its own. */
  into?: ArtboardTarget
  /**
   * Whether a layer's `style` holds the CSS written on its element that no field can say, such as
   * `width: 50%`, `padding: 1rem` or `transition`. It does unless this is false.
   */
  keepAuthoredCSS?: boolean
  /**
   * Adds the layers of what an inline SVG draws to its own, given the SVG as a file, for a page
   * whose elements carry their ids. One it adds nothing to has a picture of the drawing instead.
   */
  addDrawing?: DrawingReader
}

/**
 * The fields of a layer that some CSS would change, and their new values. CSS that says nothing
 * about a field leaves it alone, so `padding: 24px` on its own only ever changes the padding.
 */
export function cssToNodeChanges(
  graph: SceneGraph,
  node: SceneNode,
  declarations: DesignStyleDeclaration
): Partial<SceneNode> {
  const draft = structuredClone(node)
  readElementStyle(graph, draft, declarations)
  // Reading a whole style, no `font-style` means upright; reading one change, it means nothing.
  if (!('font-style' in declarations)) draft.italic = node.italic
  const fields = Object.keys(draft) as Array<keyof SceneNode>
  const written = (layer: SceneNode, field: keyof SceneNode) => JSON.stringify(layer[field])
  const changed = fields.filter((field) => written(draft, field) !== written(node, field))
  return Object.fromEntries(changed.map((field) => [field, draft[field]]))
}

/** The page of `graph` to import into: the one asked for, or in a new graph its only one. */
function targetPage(graph: SceneGraph, { into, pageName }: ToSceneGraphOptions) {
  if (into) {
    const page = graph.getNode(into.pageId)
    if (!page) throw new Error(`Page "${into.pageId}" not found`)
    return page
  }
  const name = pageName ?? 'DesignDOM'
  const page = graph.getPages().find(({ type }) => type === 'CANVAS') ?? graph.addPage(name)
  graph.setNodeFieldsRaw(page.id, { name })
  return page
}

/** An artboard for a page measured in a window, with the background of its body. */
function addArtboard(
  graph: SceneGraph,
  pageId: string,
  { width, height, bodyStyle }: NonNullable<DesignDocument['viewport']>,
  { artboardName, into }: ToSceneGraphOptions
) {
  const body = colorToFillFromCSS(pickStyle(bodyStyle, 'background-color'))
  return graph.createNode('FRAME', pageId, {
    name: artboardName ?? 'Desktop',
    x: into?.x ?? 0,
    y: into?.y ?? 0,
    width,
    height: into?.height ?? Math.ceil(height),
    clipsContent: true,
    // A browser shows a page that paints nothing on white.
    fills: body.length > 0 ? body : colorToFillFromCSS('#ffffff')
  })
}

function growToContent(graph: SceneGraph, pageId: string): void {
  const layers = graph.getChildren(pageId)
  if (layers.length === 0) return
  graph.setNodeFieldsRaw(pageId, {
    width: Math.max(...layers.map(({ x, width }) => x + width)),
    height: Math.max(...layers.map(({ y, height }) => y + height))
  })
}

/** Adds a root of HTML with no window of its own. */
function addRoot(
  graph: SceneGraph,
  builder: LayerBuilder,
  { pageId, windowWidth }: { pageId: string; windowWidth: number | undefined },
  node: DesignNode
): void {
  const layer = builder.add(pageId, node)
  if (layer && node.type === 'element' && !node.layoutBox && windowWidth !== undefined)
    graph.editNodeRaw(layer.id, (draft) => fillWindow(draft, node, windowWidth))
  if (layer?.layoutPositioning !== 'ABSOLUTE' || node.type !== 'element' || !node.layoutBox) return
  // Pinned to any of its frame's edges, it goes where that put it.
  graph.setNodeFieldsRaw(layer.id, { x: node.layoutBox.x, y: node.layoutBox.y })
}

/** Collects the ids of the layers that `add` creates. */
function layersAdded(graph: SceneGraph, add: () => void): Set<string> {
  const ids = new Set<string>()
  const stop = graph.onNodeEvents({ created: ({ id }) => ids.add(id) })
  try {
    add()
  } finally {
    stop()
  }
  return ids
}

/**
 * Turns a design document into layers. A page measured in a window becomes one artboard as wide as
 * the window, where everything is put as the browser had it; anything else goes on the page as is.
 */
export function designDocumentToSceneGraph(
  document: DesignDocument,
  options: ToSceneGraphOptions = {}
): SceneGraph {
  const graph = options.into?.graph ?? new SceneGraph()
  const page = targetPage(graph, options)
  const builder = new LayerBuilder(graph, options.addDrawing)
  const { children, viewport } = document

  const added = layersAdded(graph, () => {
    if (!viewport) {
      const root = { pageId: page.id, windowWidth: options.windowWidth }
      for (const node of children) addRoot(graph, builder, root, node)
      return
    }
    const { width, height, bodyStyle } = viewport
    const artboard = addArtboard(graph, page.id, viewport, options)
    const placement = { parentBox: { x: 0, y: 0, width, height }, byMeasure: true }
    for (const node of children) builder.add(artboard.id, node, bodyStyle, placement)
  })

  if (!options.into) growToContent(graph, page.id)
  // What fields give back is only known once a layer has its final place and parent.
  for (const id of added) {
    const layer = graph.getNode(id)
    if (!layer) continue
    const style = options.keepAuthoredCSS === false ? {} : authoredOverrides(graph, layer)
    graph.setNodeFieldsRaw(id, { style })
  }
  return graph
}
