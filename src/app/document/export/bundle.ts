import { zipSync } from 'fflate'

import type { ExportAsset } from '@kalka/core/io'

import { contentBytes, type FileToSave } from './deliver'

/** An export as files: the one asked for, and those it links to at paths relative to it. */
export interface ExportedFile extends FileToSave {
  assets?: ExportAsset[]
}

const isControl = (character: string) => character < ' ' || character === '\u007f'

/**
 * A layer's or page's name as one safe file name: it may hold separators, `..` or control
 * characters, which in an archive would unpack somewhere else.
 */
export function safeFileName(name: string): string {
  const printable = Array.from(name)
    .filter((character) => !isControl(character))
    .join('')
  return (
    printable
      .replace(/[/\\]+|\.{2,}/g, '_')
      .replace(/^[.\s]+/, '')
      .trimEnd() || 'export'
  )
}

/** The name, numbered before its extension when the archive has one like it, as `Frame (2).png`. */
function freeName(name: string, isTaken: (name: string) => boolean): string {
  const [, stem = name, extension = ''] = /^(.*)(\.[^.]*)$/s.exec(name) ?? []
  let free = name
  for (let copy = 2; isTaken(free); copy++) free = `${stem} (${copy})${extension}`
  return free
}

/** One archive of the files and what they link to. */
export function zipFiles(files: readonly ExportedFile[]): Uint8Array {
  const entries = new Map<string, Uint8Array>()
  for (const { name, content, assets = [] } of files) {
    const entry = freeName(safeFileName(name), (taken) => entries.has(taken))
    entries.set(entry, contentBytes(content))
    for (const asset of assets) {
      const path = asset.path.split('/').map(safeFileName).join('/')
      // Assets are named by their content, so a path two exports share holds the same file.
      if (!entries.has(path)) entries.set(path, contentBytes(asset.content))
    }
  }
  return zipSync(Object.fromEntries(entries))
}
