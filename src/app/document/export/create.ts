import { groupBy, uniq } from 'es-toolkit/array'

import type { Editor } from '@kalka/core/editor'
import {
  documentFrames,
  findPageId,
  renderFramesToPDF,
  type BuiltinIOFormatId,
  type ExportRequest,
  type IOFormatAdapter,
  type IORegistry,
  type RasterExportFormat
} from '@kalka/core/io'
import { renderNodesToImage } from '@kalka/core/io/formats/raster'
import type { SceneGraph } from '@kalka/scene-graph'
import { loadCanvasKit } from '@kalka/vue'

import { downloadBlob } from '@/app/document/io/download'
import { IS_TAURI } from '@/constants'

import { safeFileName, zipFiles, type ExportedFile } from './bundle'
import { deliverFile, type FileToSave } from './deliver'
import { domPrintPDF, domRasterize } from './dom-raster'

type ExportTarget = ExportRequest['target']

export interface ExportOptions {
  scale?: number
  quality?: number
  /**
   * HTML only: images linked as files beside the page, saved together as a zip (the default), or
   * embedded so the page is one self-contained file.
   */
  htmlImages?: 'files' | 'embedded'
}

export interface ExportTargetRequest {
  target: ExportTarget
  formatId: string
  options?: ExportOptions
}

/** Formats written as text, which never draw with Skia. */
const TEXT_FORMATS = new Set([
  'svg',
  'html',
  'jsx',
  'tailwind-jsx',
  'kalka',
  'pen',
  'astro',
  'react',
  'shopify',
  'wordpress'
])
/** Formats the desktop app draws and prints from an offscreen window rather than with Skia. */
const DESKTOP_DRAWN_FORMATS = new Set(['png', 'jpg', 'pdf'])
const BROWSER_DRAWING = { rasterize: domRasterize, printPDF: domPrintPDF }
const ZIP = { label: 'ZIP', extension: 'zip', mime: 'application/zip' }
const PDF = { label: 'PDF', extension: 'pdf', mime: 'application/pdf' }

/** Whether exporting `formatId` draws with CanvasKit, which then loads first. */
function drawsWithCanvasKit(formatId: string): boolean {
  return !TEXT_FORMATS.has(formatId) && !(IS_TAURI && DESKTOP_DRAWN_FORMATS.has(formatId))
}

/** The name of the one layer or page exported; a selection of several has none. */
function targetName(graph: SceneGraph, target: ExportTarget): string {
  if (target.scope === 'page') return graph.getNode(target.pageId)?.name ?? 'Page'
  const ids = target.scope === 'node' ? [target.nodeId] : []
  if (target.scope === 'selection') ids.push(...target.nodeIds)
  return (ids.length === 1 && graph.getNode(ids[0])?.name) || 'Export'
}

/** What the format is asked for, of the options the person chose. */
function formatOptions(format: IOFormatAdapter, options: ExportOptions): unknown {
  const { scale = 1, quality, htmlImages } = options
  if (format.id !== 'html') return format.exportOptions?.scale ? { scale, quality } : undefined
  // A page to open from disk, which links its images as files unless one self-contained file is
  // asked for. It carries the fonts its text uses, so it draws the same on another machine.
  return {
    html: 'standalone',
    assets: htmlImages === 'embedded' ? 'inline' : 'external',
    fonts: 'used'
  }
}

interface ExportSetup {
  /** The formats there are. */
  io: IORegistry
  download?: typeof downloadBlob
}

/** Everything that saves the document, or a part of it, in another format. */
export function createDocumentExportActions(
  editor: Editor,
  { io, download = downloadBlob }: ExportSetup
) {
  const { state } = editor

  /** A picture of some layers, on whichever page holds them, or of all that `pageId` holds. */
  async function renderExportImage(
    nodeIds: string[],
    scale: number,
    format: RasterExportFormat,
    pageId = state.currentPageId
  ): Promise<Uint8Array | null> {
    const { graph } = editor
    const drawn = nodeIds.length > 0 ? nodeIds : graph.getChildren(pageId).map(({ id }) => id)
    if (drawn.length === 0) return null
    const page = findPageId(graph, drawn[0]) ?? pageId
    const layers = { graph, pageId: page, nodeIds: drawn }
    const byBrowser = await domRasterize({ ...layers, scale, format })
    if (byBrowser) return byBrowser
    // Where the canvas cannot draw these layers itself, Skia does, loaded for it.
    const skia = await loadCanvasKit(editor)
    return skia ? renderNodesToImage(skia, layers, { scale, format }) : null
  }

  async function exportFile({
    target,
    formatId,
    options = {}
  }: ExportTargetRequest): Promise<ExportedFile> {
    const format = io.getFormat(formatId)
    if (!format) throw new Error(`Unknown export format: ${formatId}`)
    const isProject = format.category === 'project'
    const name = isProject ? state.documentName || 'Site' : targetName(editor.graph, target)
    const nameWith = (extension: string) =>
      safeFileName(
        format.exportOptions?.scale
          ? `${name}@${options.scale ?? 1}x.${extension}`
          : `${name}.${extension}`
      )

    if (drawsWithCanvasKit(format.id)) await loadCanvasKit(editor)
    const { renderer } = editor
    const { data, extension, mimeType, assets } = await io.exportContent(
      formatId,
      {
        graph: editor.graph,
        target,
        // A page is told the name it is saved under, which names the folder of the files it links,
        // and a project is called by it.
        fileName: format.id === 'html' || isProject ? nameWith(format.extensions[0]) : undefined
      },
      formatOptions(format, options),
      renderer ? { canvasKit: renderer.ck, renderer, ...BROWSER_DRAWING } : BROWSER_DRAWING
    )
    const type = { label: format.label, extension, mime: mimeType }
    return { name: nameWith(extension), type, content: data, assets }
  }

  /** Layers that go in one project, as its pages, asked for together. */
  function withWholeProjects(requests: readonly ExportTargetRequest[]): ExportTargetRequest[] {
    const isPage = ({ target, formatId }: ExportTargetRequest) =>
      target.scope === 'node' && io.getFormat(formatId)?.category === 'project'
    const pages = groupBy(requests.filter(isPage), ({ formatId }) => formatId)
    const projects = Object.entries(pages).map(([formatId, parts]): ExportTargetRequest => {
      const nodeIds = parts.flatMap(({ target }) => (target.scope === 'node' ? target.nodeId : []))
      return { formatId, target: { scope: 'selection', nodeIds: uniq(nodeIds) } }
    })
    return [...requests.filter((request) => !isPage(request)), ...projects]
  }

  /** Files that belong together travel as one: a page beside the images it links, or several. */
  function packed(files: readonly ExportedFile[], archiveName: string): FileToSave {
    const [first] = files
    if (files.length === 1 && !first.assets?.length) return first
    const name = files.length === 1 ? first.name.replace(/\.[^.]*$/, '') : archiveName
    return { name: `${name}.zip`, type: ZIP, content: zipFiles(files) }
  }

  /** Exports each target in its format, all saved as one file. */
  async function exportTargets(requests: readonly ExportTargetRequest[]): Promise<void> {
    if (requests.length === 0) return
    const files: ExportedFile[] = []
    for (const request of withWholeProjects(requests)) files.push(await exportFile(request))
    const names = new Set(requests.map(({ target }) => targetName(editor.graph, target)))
    const archiveName = names.size === 1 ? safeFileName([...names][0]) : 'export'
    await deliverFile(packed(files, archiveName), download)
  }

  return {
    renderExportImage,
    exportTargets,
    /** Exports the selected layers, or the page when none is. */
    exportSelection(scale: number, formatId: BuiltinIOFormatId): Promise<void> {
      const nodeIds = [...state.selectedIds]
      const target: ExportTarget =
        nodeIds.length > 0
          ? { scope: 'selection', nodeIds }
          : { scope: 'page', pageId: state.currentPageId }
      return exportTargets([{ target, formatId, options: { scale } }])
    },
    /**
     * Every top-level frame of every page in one PDF, a frame to a page, as Figma's File › Export
     * frames to PDF. False when the document has no frame to print.
     */
    async exportFramesToPDF(): Promise<boolean> {
      const title = safeFileName(state.documentName || 'Untitled')
      const content = await renderFramesToPDF(editor.graph, documentFrames(editor.graph), { title })
      return content !== null && deliverFile({ name: `${title}.pdf`, type: PDF, content }, download)
    }
  }
}
