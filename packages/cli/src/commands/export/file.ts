import { basename, extname, resolve } from 'node:path'

import type { ExportResult } from '@kalka/core/io'
import type { SceneGraph } from '@kalka/scene-graph'

import { optionalNumber } from '#cli/args'
import { ok } from '#cli/format'
import { io, loadDocument, loadPages, requirePage } from '#cli/headless'
import { print, stop } from '#cli/output'
import { electronRenderContext } from '#cli/render/electron'
import { useBrowserLayout } from '#cli/render/layout'

import { applyExportFontPolicy, exportFontRoots } from './font-policy'
import { takesScale } from './formats'
import type { ExportArgs } from './options'
import { writeExport } from './write'

/** The formats that hold a whole document, and do unless a page or layer is named. */
const DOCUMENT_FORMATS = new Set(['FIG', 'PPTX'])

/** The options of a format, from those of the command. */
function formatOptions(format: string, args: ExportArgs): unknown {
  if (format === 'FIG') return { renderThumbnail: true }
  if (format === 'HTML') {
    const { html, css: style, assets, fonts = 'none', reset, pretty } = args
    return { html, style, assets, fonts, reset, pretty }
  }
  if (!takesScale(format)) return undefined
  return { format, scale: Number(args.scale), quality: optionalNumber(args.quality) }
}

/** `design.svg`, or `design@2x.png` for a format with a scale. */
function defaultName(file: string, formatId: string, scale: number | undefined): string {
  const extension = io.getFormat(formatId)?.extensions[0] ?? formatId
  return `${basename(file, extname(file))}${scale ? `@${scale}x` : ''}.${extension}`
}

/** What is exported: a layer, a page, or everything. */
type Scope = { scope: 'node'; nodeId: string } | { scope: 'page'; pageId: string }

function render(
  graph: SceneGraph,
  formatId: string,
  target: Scope | { scope: 'document' },
  fileName: string,
  options: unknown
): Promise<ExportResult> {
  if (target.scope === 'document' && formatId === 'fig') {
    // A document is saved, not exported, and takes the name of its file.
    const documentName = fileName.replace(/\.fig$/i, '')
    return io.writeDocument('fig', graph, Object.assign({ documentName }, options))
  }
  const content = { graph, target, fileName }
  return io.exportContent(formatId, content, options, electronRenderContext())
}

function targetLabel({ page, node }: ExportArgs, wholeDocument: boolean): string {
  if (wholeDocument) return 'whole document'
  if (node) return `node ${node}`
  return page ? `page "${page}"` : 'first page'
}

export async function exportFromFile(
  format: string,
  file: string,
  args: ExportArgs
): Promise<void> {
  useBrowserLayout()
  const graph = await loadDocument(file)
  const { id: pageId } = requirePage(graph, args.page)
  if (args.page && args.node) stop('--page and --node cannot be used together.')

  const wholeDocument = DOCUMENT_FORMATS.has(format) && !args.page && !args.node
  // A layer may be on any page.
  await loadPages(graph, wholeDocument || args.node ? undefined : pageId)
  const pageIds = graph.getPages().map((page) => page.id)
  const roots = exportFontRoots(args.node, pageId, pageIds, wholeDocument)
  await applyExportFontPolicy(graph, roots, format, args['font-policy'])
  if (args.thumbnail) {
    stop('Thumbnail export is not supported by the shared file export path yet.')
  }

  // JSX with Tailwind classes is a format of its own.
  const isTailwindJSX = format === 'JSX' && args.style === 'tailwind'
  const formatId = isTailwindJSX ? 'tailwind-jsx' : format.toLowerCase()
  const scale = takesScale(format) ? Number(args.scale) : undefined
  const path = resolve(args.output || defaultName(file, formatId, scale))
  const part: Scope = args.node ? { scope: 'node', nodeId: args.node } : { scope: 'page', pageId }
  const target = wholeDocument ? ({ scope: 'document' } as const) : part
  const result = await render(graph, formatId, target, basename(path), formatOptions(format, args))
  await writeExport(path, result)
  print(ok(`Target: ${targetLabel(args, wholeDocument)}`))
}
