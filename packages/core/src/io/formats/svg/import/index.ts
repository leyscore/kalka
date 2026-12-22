import { WHITE, type SceneGraph, type SceneNode } from '@kalka/scene-graph'
import type { Size } from '@kalka/scene-graph/primitives'

import { parseSVGDocument } from '#core/io/formats/svg/document'
import { parseSVGSize, svgRootId } from '#core/io/formats/svg/metadata'
import { svgToVectorPaths, type SVGVectorizeResult } from '#core/vector/vectorize/svg/to-vectors'

import { addSVGLayers } from './layers'

export { svgImportFonts } from './text'

/** What an SVG file draws, read once and ready to become layers. */
export interface SVGImportData extends SVGVectorizeResult, Size {
  /** The root `<svg>` element's `id`, which names the imported layer. */
  name: string | null
  /** Without a width, height, or viewBox the SVG has no frame, only a group of its layers. */
  sized: boolean
}

export interface SVGImportOptions {
  name?: string
  defaultColor?: string
  x?: number
  y?: number
  /** Keep the frame of an SVG that draws nothing, as `figma.createNodeFromSvg` does. */
  keepEmpty?: boolean
}

const NOTHING: SVGVectorizeResult = {
  paths: [],
  texts: [],
  contentBounds: { x: 0, y: 0, width: 0, height: 0 }
}

/** The layers SVG markup draws, or null when it does not parse as SVG. */
export function prepareSVGImport(
  source: string,
  { defaultColor }: Pick<SVGImportOptions, 'defaultColor'> = {}
): SVGImportData | null {
  if (!parseSVGDocument(source)) return null
  const size = parseSVGSize(source)
  const drawn = svgToVectorPaths(source, size, { defaultColor, preserveAspectRatio: true })
  const sized = parseSVGSize(source, { width: 0, height: 0 }).width > 0
  return { ...size, name: svgRootId(source), sized, ...(drawn ?? NOTHING) }
}

/** The layer an import's layers go in: a white frame of the SVG's size, or a group without one. */
function addRoot(
  graph: SceneGraph,
  parentId: string,
  { sized, name, width, height }: SVGImportData,
  options: SVGImportOptions
): SceneNode {
  const { x = 0, y = 0 } = options
  const given = options.name ?? name
  if (!sized) return graph.createNode('GROUP', parentId, { name: given ?? 'Group', x, y })
  return graph.createNode('FRAME', parentId, {
    name: given ?? 'Frame',
    x,
    y,
    width,
    height,
    fills: [{ type: 'SOLID', color: WHITE, opacity: 1, visible: true }],
    clipsContent: true
  })
}

/** Adds a read SVG's layers under a new layer in `parentId`; null when it draws nothing. */
export function createSVGNodesFromImport(
  graph: SceneGraph,
  parentId: string,
  data: SVGImportData,
  options: SVGImportOptions = {}
): SceneNode | null {
  const rootId = addRoot(graph, parentId, data, options).id
  let isKept = false
  try {
    addSVGLayers(graph, rootId, data)
    // Fitting the groups can remove the root itself, when it is a group left empty.
    const root = graph.getNode(rootId)
    isKept = root !== undefined && (options.keepEmpty === true || root.childIds.length > 0)
    return isKept && root ? root : null
  } finally {
    if (!isKept) graph.deleteNode(rootId)
  }
}

/** Adds the layers SVG markup draws; null when it is not SVG or draws nothing. */
export function createSVGNodes(
  graph: SceneGraph,
  parentId: string,
  source: string,
  options: SVGImportOptions = {}
): SceneNode | null {
  const data = prepareSVGImport(source, options)
  return data && createSVGNodesFromImport(graph, parentId, data, options)
}
