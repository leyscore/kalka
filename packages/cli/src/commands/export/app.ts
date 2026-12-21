import { resolve } from 'node:path'

import { toUint8Array } from 'js-base64'

import { rpc } from '#cli/app/client'
import { targetOf } from '#cli/app/target'
import { openDocuments } from '#cli/commands/documents/list'
import { stop } from '#cli/output'

import type { ExportArgs } from './options'
import { writeExportFile } from './write'

/** The formats that the app exports by itself. The others need the document file. */
const APP_FORMATS = new Set(['PNG', 'JPG', 'WEBP', 'SVG', 'PDF', 'TAILWIND-JSX'])

/** The id of a page by its name, since the app knows pages by id. */
async function pageIdNamed(name: string, documentId: string | undefined): Promise<string> {
  const documents = await openDocuments()
  const document = documents.find(({ id, active }) => (documentId ? id === documentId : active))
  if (!document) {
    return stop(documentId ? `Document "${documentId}" not found.` : 'No active document.')
  }
  const page = document.pages.find((candidate) => candidate.name === name)
  if (page) return page.id
  const names = document.pages.map((candidate) => candidate.name)
  return stop(`Page "${name}" not found. Available: ${names.join(', ')}`)
}

async function exportTarget(args: ExportArgs) {
  const target = targetOf(args)
  if (!args.page) return target
  const other = [args.node && '--node', args['page-id'] && '--page-id'].find(Boolean)
  if (other) stop(`--page and ${other} cannot be used together.`)
  return { ...target, page_id: await pageIdNamed(args.page, args['document-id']) }
}

/** Exports from the running app: a layer, a page, or without either the selection. */
export async function exportFromApp(format: string, args: ExportArgs): Promise<void> {
  const target = await exportTarget(args)
  const ids = args.node ? [args.node] : undefined
  const extension = format.toLowerCase()
  const write = (content: string | Uint8Array) =>
    writeExportFile(resolve(args.output || `export.${extension}`), content)

  if (!APP_FORMATS.has(format)) {
    stop(`${format} export is only available in file mode right now.`)
  }
  if (format === 'SVG' || format === 'PDF') {
    const { svg, base64 } = await rpc<{ svg?: string; base64?: string }>('tool', {
      ...target,
      name: `export_${extension}`,
      args: { ids }
    })
    const content = format === 'SVG' ? svg : base64 && toUint8Array(base64)
    if (!content) return stop('Nothing to export.')
    return write(content)
  }

  const { base64 } = await rpc<{ base64: string }>('export', {
    ...target,
    nodeIds: ids,
    // Without a scope, the app exports the selection.
    scope: !ids && target.page_id ? 'page' : undefined,
    scale: Number(args.scale),
    format: extension
  })
  return write(toUint8Array(base64))
}
