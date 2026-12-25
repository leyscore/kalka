import { readdir } from 'node:fs/promises'
import { basename, extname, resolve } from 'node:path'

import {
  exportSite,
  exportSiteArchive,
  SITE_FRAMEWORKS,
  type SiteFramework
} from '@kalka/core/io/formats/site'

import { ok, plural } from '#cli/format'
import { loadDocument, loadPages, requirePage } from '#cli/headless'
import { writeFolderFiles } from '#cli/kalka-folder'
import { orStop, print, stop } from '#cli/output'
import { useBrowserLayout } from '#cli/render/layout'

import type { ExportTarget } from './font-policy'
import type { ExportArgs } from './options'
import { writeExportFile } from './write'

export function siteFramework(format: string): SiteFramework | undefined {
  return SITE_FRAMEWORKS.find((framework) => framework === format.toLowerCase())
}

/** Ends the run rather than write over files that someone may have changed since. */
async function requireEmpty(folder: string): Promise<void> {
  const files = await readdir(folder).catch(() => [])
  if (files.length > 0) {
    stop(`${folder} already has files. Pass --overwrite to replace those of the export.`)
  }
}

/**
 * Writes a document as a project of a framework: a folder, or one archive when the output is a
 * `.zip`. It has the screens of every page, those of `--page`, or `--node` alone.
 */
export async function exportSiteFromFile(
  framework: SiteFramework,
  file: string,
  { page, node, output, fonts, overwrite }: ExportArgs
): Promise<void> {
  if (page && node) stop('--page and --node cannot be used together.')
  useBrowserLayout()
  const graph = await loadDocument(file)
  const pageId = page ? requirePage(graph, page).id : undefined
  await loadPages(graph, pageId)

  const title = basename(file, extname(file))
  const path = resolve(output || `${title}-${framework}`)
  const isArchive = extname(path).toLowerCase() === '.zip'
  if (!isArchive && !overwrite) await requireEmpty(path)

  const part: ExportTarget = pageId ? { scope: 'page', pageId } : { scope: 'document' }
  const target: ExportTarget = node ? { scope: 'node', nodeId: node } : part
  const options = { name: title, fonts: fonts !== 'none' }
  if (isArchive) {
    const archive = await orStop(() => exportSiteArchive(graph, target, framework, options))
    return writeExportFile(path, archive)
  }
  const files = await orStop(() => exportSite(graph, target, framework, options))
  await writeFolderFiles(path, files)
  print(ok(`Exported ${plural(files.length, 'file')} to ${path}`))
}
