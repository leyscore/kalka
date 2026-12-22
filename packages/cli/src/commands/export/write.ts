import { writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'

import type { ExportResult } from '@kalka/core/io'

import { ok } from '#cli/format'
import { writeFolderFiles } from '#cli/kalka-folder'
import { print, printWarnings } from '#cli/output'

export async function writeExportFile(path: string, content: string | Uint8Array): Promise<void> {
  await writeFile(path, content)
  print(ok(`Exported ${path} (${(content.length / 1024).toFixed(1)} KB)`))
}

/** Writes an export, and beside it the files it refers to. */
export async function writeExport(
  path: string,
  { data, assets = [], warnings }: ExportResult
): Promise<void> {
  await writeExportFile(path, data as string | Uint8Array)
  await writeFolderFiles(dirname(path), assets)
  if (assets.length > 0) print(ok(`Assets: ${assets.length} files`))
  printWarnings(warnings)
}
