import type { CanvasKit } from 'canvaskit-wasm'

import type { SceneGraph } from '@kalka/scene-graph'
import type { RenderColorSpace } from '@kalka/scene-graph/color'
import type { Color } from '@kalka/scene-graph/primitives'

import type { SkiaRenderer } from '#core/canvas'

import type { RasterExportFormat } from './formats/raster'

export type IOFormatRole = 'native-document' | 'interchange-document' | 'derived-export'

/** `project` is a site to build, zipped: all the layers asked for are pages of one. */
export type IOFormatCategory = 'document' | 'raster' | 'vector' | 'code' | 'print' | 'project'

export type IOTextEncoding = 'utf8'

/** A file's content: text, or bytes. */
export type IOData = string | Uint8Array

/** A file to read, with what is known of its format. */
export interface ReadDocumentInput {
  data: Uint8Array
  name?: string
  mimeType?: string
}

export interface ReadDocumentResult {
  graph: SceneGraph
  sourceFormat: string
}

/** The part of a document to export. */
export type ExportTarget =
  | { scope: 'document' }
  | { scope: 'page'; pageId: string }
  | { scope: 'selection'; nodeIds: string[] }
  | { scope: 'node'; nodeId: string }

export interface ExportRequest {
  graph: SceneGraph
  target: ExportTarget
  fileName?: string
}

/** What a raster export draws: layers of one page, at a scale, in a format. */
export interface NodeRasterRequest {
  graph: SceneGraph
  pageId: string
  nodeIds: string[]
  scale: number
  format: RasterExportFormat
  quality?: number
  /** The color the layers are drawn on, such as a `.fig` thumbnail's page; transparent without. */
  background?: Color
}

/**
 * Draws layers with the engine that draws the canvas. Returns null when it cannot, and the export
 * falls back to CanvasKit.
 */
export type NodeRasterizer = (request: NodeRasterRequest) => Promise<Uint8Array | null>

/** Prints layers to PDF with the engine that draws the canvas; null falls back to jsPDF. */
export type NodePrinter = (
  request: Pick<NodeRasterRequest, 'graph' | 'pageId' | 'nodeIds'>
) => Promise<Uint8Array | null>

export interface IOContext {
  canvasKit?: CanvasKit
  renderer?: SkiaRenderer
  rasterize?: NodeRasterizer
  printPDF?: NodePrinter
}

export interface FigWriteOptions {
  thumbnailPageId?: string
  renderThumbnail?: boolean
  /** The name the file's `meta.json` records; the export's `fileName` without `.fig` otherwise. */
  documentName?: string
}

export interface RasterExportOptions {
  scale?: number
  quality?: number
  colorSpace?: RenderColorSpace
  format: RasterExportFormat
}

export interface SVGExportOptions {
  /** Whether the file starts with an XML declaration, as it does unless this is false. */
  xmlDeclaration?: boolean
  /** The color space colors are written in; sRGB unless set. */
  colorSpace?: RenderColorSpace
}

/** One more file of an export, to save in the same folder under `path`. */
export interface ExportAsset {
  path: string
  content: IOData
}

export interface ExportResult {
  format: string
  mimeType: string
  extension: string
  data: IOData
  encoding?: IOTextEncoding
  /** What has to be saved with the main file for it to look right. */
  assets?: ExportAsset[]
  /** What the written file cannot carry, or its reader will not show, for the user to know. */
  warnings?: string[]
}

export interface HTMLExportOptions {
  html?: 'fragment' | 'standalone'
  style?: 'inline' | 'tailwind'
  assets?: 'inline' | 'external'
  /**
   * `assets` ships web fonts with external assets. `loaded` ships the files Kalka draws the
   * canvas with instead, and lists the fallback families after each text's fonts, as the canvas
   * does: for pages drawn as images, not for pages someone keeps. `used` ships those files for
   * the faces the text names and nothing else, so a page someone keeps draws as the canvas does
   * on a machine without its fonts, offline.
   */
  fonts?: 'assets' | 'loaded' | 'used' | 'none'
  /** The base styles in the page, in a `reset.css` file of their own, or left out. */
  reset?: 'inline' | 'file' | 'none'
  /** Indented HTML and one CSS declaration per line; exported files default to it. */
  pretty?: boolean
  /**
   * Marks each element with the layer it came from, for tools that map the HTML back to the
   * document. Exported files leave it out: it is editor data, not part of the page.
   */
  sourceIds?: boolean
  /**
   * Device pixels to a CSS pixel the page is drawn at, for pages drawn as images: strokes thinner
   * than a device pixel then draw only the colour they cover, as in Figma.
   */
  hairlineScale?: number
}

/** What a format can do; what it leaves out, it cannot. */
export type IOFormatSupport = Partial<
  Record<
    `${'read' | 'write'}Document` | `export${'Document' | 'Page' | 'Selection' | 'Node'}`,
    boolean
  >
>

/** The export settings that change what a format writes. */
export type IOFormatExportOptions = Partial<Record<'scale' | 'quality' | 'colorSpace', boolean>>

/** A file format: what it is, what it can do, and a function for each of those things. */
export interface IOFormatAdapter<Id extends string = string> {
  id: Id
  label: string
  role: IOFormatRole
  category: IOFormatCategory
  /** Without the dot; files are written with the first. */
  extensions: string[]
  mimeTypes: string[]
  support: IOFormatSupport
  exportOptions?: IOFormatExportOptions

  /** Whether it reads a file with this name, or this MIME type. */
  matchesFile?(fileName: string, mimeType?: string): boolean
  readDocument?(file: ReadDocumentInput, context?: IOContext): Promise<ReadDocumentResult>
  writeDocument?(graph: SceneGraph, options?: unknown, context?: IOContext): Promise<ExportResult>
  exportContent?(what: ExportRequest, options?: unknown, context?: IOContext): Promise<ExportResult>
}
