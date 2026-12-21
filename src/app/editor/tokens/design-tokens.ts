import { uniq } from 'es-toolkit/array'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'

import type { DesignTokenSourceFile } from '@kalka/core/io/formats/design-tokens'

import { saveExportedFile } from '@/app/document/export/files'
import { downloadBlob } from '@/app/document/io/browser'
import type { EditorStore } from '@/app/editor/active-store'
import { notificationMessages } from '@/app/i18n/notifications'
import { toast } from '@/app/shell/ui'

/** What the file picker of a token import offers: token files, and archives of them. */
export const DESIGN_TOKEN_FILE_ACCEPT = ['.json', '.tokens', '.zip'].join(',')

/** A token file that is not hidden, nor in a hidden folder such as the `._` copies macOS adds to archives. */
function holdsTokens(path: string): boolean {
  const hidden = path.split('/').some((segment) => segment.startsWith('.'))
  return !hidden && /\.(?:json|tokens)$/i.test(path)
}

/**
 * Saves the variables and styles of the document as W3C design tokens: an archive with a file
 * per mode of each collection, the styles, and the resolver that puts them together.
 */
export async function exportDesignTokenArchive({ graph, state }: EditorStore): Promise<void> {
  const { exportDesignTokens } = await import('@kalka/core/io/formats/design-tokens')
  const { files, issues } = exportDesignTokens(graph)
  const archive = Object.fromEntries(
    files.map(({ path, content }) => [path, strToU8(JSON.stringify(content, null, 2) + '\n')])
  )
  const fileName = `${state.documentName || 'Design'} tokens.zip`
  const zip = zipSync(archive)
  await saveExportedFile(zip, fileName, 'Design tokens', '.zip', 'application/zip', downloadBlob)
  const names = uniq(
    issues.map((issue) => (issue.kind === 'unsupported-effect' ? issue.style : issue.token))
  )
  if (names.length > 0)
    toast.warning(notificationMessages.get().designTokensLeftOut({ names: names.join(', ') }))
}

async function readArchive(file: File): Promise<DesignTokenSourceFile[]> {
  const bytes = new Uint8Array(await file.arrayBuffer())
  const entries = unzipSync(bytes, { filter: ({ name }) => holdsTokens(name) })
  return Object.entries(entries).map(([path, content]) => ({ path, text: strFromU8(content) }))
}

/**
 * The token files among the picked ones, archives opened, in the order they were picked. A file
 * keeps its path in the folder or archive it came from: a resolver's `$ref`s and collections
 * made of folders are found by it.
 */
export async function readDesignTokenFiles(
  picked: readonly File[]
): Promise<DesignTokenSourceFile[]> {
  const read = picked.map(async (file) => {
    if (/\.zip$/i.test(file.name)) return readArchive(file)
    const path = file.webkitRelativePath || file.name
    return holdsTokens(path) ? [{ path, text: await file.text() }] : []
  })
  return (await Promise.all(read)).flat()
}
