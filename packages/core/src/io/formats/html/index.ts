import { compact, omit } from 'es-toolkit'

import {
  exportHTMLBundle,
  FontFaceRequests,
  layerProjection,
  withResponsiveStyles,
  writtenLayerDocument,
  type DesignDocument,
  type ProjectionOptions,
  type WebFontFaceAsset,
  type WebFontFaceResolver
} from '@kalka/dom-css/export'
import type { SceneGraph } from '@kalka/scene-graph'

import type { ExportAsset, HTMLExportOptions } from '#core/io/types'
import { fontManager } from '#core/text/fonts'
import { exportWebFontFaceAssets } from '#core/text/web-font/assets'
import { resolveHTMLImageReferences } from '#core/tools/html/images'

import { loadedFontFaceAssets, withProjectFonts } from './fonts'
import { markedPage } from './marked'
import { vectorElement } from './vectors'

/** What places a layer inside its parent, which an exported page does not have. */
const PLACEMENT = ['position', 'left', 'top', 'right', 'bottom', 'inset']

/**
 * The exported layer drawn where the page starts, as a top-level frame is. A layer from inside a
 * section or frame keeps the offset its parent placed it at otherwise, so the page, and the image
 * or PDF drawn from it, show it moved by that much and cut off. It stays the containing block of
 * the layers placed inside it.
 */
function unplaced(projected: DesignDocument): DesignDocument {
  for (const root of projected.children) {
    if (root.type !== 'element') continue
    const style = root.inlineStyle ?? {}
    if (style.position !== 'absolute' && style.position !== 'fixed') continue
    root.inlineStyle = { ...omit(style, PLACEMENT), position: 'relative' }
  }
  return projected
}

/** The code the one exported layer was written as, when that is the page to give. */
function writtenCode(
  graph: SceneGraph,
  nodeIds: readonly string[],
  { html, style, sourceIds }: HTMLExportOptions
): string | undefined {
  if (html !== 'standalone' || style === 'tailwind') return undefined
  const artboard = nodeIds.length === 1 ? graph.getNode(nodeIds[0]) : undefined
  const code = artboard && sourceIds ? markedPage(graph, artboard) : artboard?.written?.html
  return code === undefined ? undefined : resolveHTMLImageReferences(graph, code)
}

/** The code of the exported layers with utilities for its rules, when all of them have code. */
function writtenUtilities(
  graph: SceneGraph,
  nodeIds: readonly string[],
  { style, sourceIds }: HTMLExportOptions
): DesignDocument | undefined {
  if (style !== 'tailwind' || nodeIds.length === 0) return undefined
  const layers = compact(nodeIds.map((id) => writtenLayerDocument(graph, id, { sourceIds })))
  if (layers.length < nodeIds.length) return undefined
  return { ...layers[0], children: layers.flatMap(({ children }) => children) }
}

/** What every layer of a page is written with. */
type Projection = Pick<
  ProjectionOptions,
  'includeSourceIds' | 'fontFallbacks' | 'hairlineScale' | 'tokens'
>

/** The given layers as one page. */
export function pageDocument(
  graph: SceneGraph,
  nodeIds: readonly string[],
  projection: Projection
): DesignDocument {
  const project = layerProjection(graph, { ...projection, vectorElement })
  const layers = nodeIds.map((id) => unplaced(project(id)))
  // One projection notes the variables of all its layers together, for the page to define once.
  const tokens = layers.at(0)?.tokens
  return {
    type: 'document',
    sourceGraph: graph,
    tokens,
    children: layers.flatMap((layer) => layer.children)
  }
}

/** The given layers as one page whose breakpoints are media rules, which need a stylesheet. */
export function responsiveDocument(
  graph: SceneGraph,
  nodeIds: readonly string[],
  projection: Projection
): DesignDocument {
  return withResponsiveStyles(
    graph,
    pageDocument(graph, nodeIds, projection),
    (id) => pageDocument(graph, [id], projection).children[0]
  )
}

/** The font files that the layers' text is drawn with, in `folder`. */
export async function layerFonts(
  graph: SceneGraph,
  nodeIds: readonly string[],
  drawn: DesignDocument,
  folder: string
): Promise<WebFontFaceAsset[]> {
  const resolve = withProjectFonts(graph.fonts, fontResolver({ fonts: 'used' }, graph, nodeIds))
  const faces = new FontFaceRequests().addDocument(drawn).all()
  return resolve === 'none' || faces.length === 0 ? [] : resolve(faces, folder)
}

/** Every character the layers draw, for the font files that hold them. */
function drawnText(graph: SceneGraph, nodeIds: readonly string[]): string {
  const characters = new Set<string>()
  const visit = (id: string) => {
    const node = graph.getNode(id)
    if (!node) return
    // A text set in capitals draws letters its own does not hold.
    for (const character of `${node.text}${node.text.toUpperCase()}`) characters.add(character)
    node.childIds.forEach(visit)
  }
  nodeIds.forEach(visit)
  return [...characters].join('')
}

/** Where a page's fonts come from, by the choice the export was given. */
function fontResolver(
  { fonts }: HTMLExportOptions,
  graph: SceneGraph,
  nodeIds: readonly string[]
): WebFontFaceResolver | 'none' {
  const { interVersion } = graph
  switch (fonts) {
    case 'loaded':
      return loadedFontFaceAssets(interVersion)
    case 'used': {
      const text = drawnText(graph, nodeIds)
      return loadedFontFaceAssets(interVersion, { fallbacks: false, text })
    }
    case 'assets':
      return async (faces, folder) => {
        const request = { fonts: faces, assetBasePath: folder, interVersion }
        return (await exportWebFontFaceAssets(request)).assets
      }
    default:
      return 'none'
  }
}

/** A file's name without its folders, however the system separates them, or its extension. */
function baseName(fileName: string): string {
  const name = fileName.slice(Math.max(fileName.lastIndexOf('/'), fileName.lastIndexOf('\\')) + 1)
  const dot = name.lastIndexOf('.')
  return dot === -1 ? name : name.slice(0, dot)
}

/**
 * The given layers as a web page, with the files it refers to. They go in a folder named after
 * the page: `card.html` keeps its own in `card.assets/`.
 */
export async function renderNodesToHTML(
  graph: SceneGraph,
  nodeIds: string[],
  options: HTMLExportOptions = {},
  fileName = ''
): Promise<{ html: string; assets: ExportAsset[] }> {
  const { html, style, assets, reset, pretty, sourceIds = false, hairlineScale } = options
  const projection: Projection = {
    includeSourceIds: sourceIds,
    fontFallbacks: options.fonts === 'loaded' ? fontManager.fallbackFamilies() : [],
    hairlineScale
  }
  const written = writtenCode(graph, nodeIds, options)
  const utilities = writtenUtilities(graph, nodeIds, options)
  const project =
    written === undefined && html === 'standalone' && style !== 'tailwind'
      ? responsiveDocument
      : pageDocument
  const page = project(graph, nodeIds, projection)

  const name = baseName(fileName)
  const { files, entrypoint } = await exportHTMLBundle(page, {
    html,
    style,
    assets,
    reset,
    pretty,
    fonts: withProjectFonts(graph.fonts, fontResolver(options, graph, nodeIds)),
    assetBasePath: `${name || 'export'}.assets`,
    // A browser tab shows the file's name, or the layer's when the page is not saved as one.
    title: name || graph.getNode(nodeIds[0] ?? '')?.name.trim() || '',
    // Tools that map elements back to layers read every declaration on its element.
    shareStyles: !sourceIds,
    written,
    utilities
  })
  const entry = files.find(({ path }) => path === entrypoint)
  if (typeof entry?.content !== 'string') throw new Error('HTML export produced no page')
  return { html: entry.content, assets: files.filter((file) => file !== entry) }
}
