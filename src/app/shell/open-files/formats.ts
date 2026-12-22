import { uniq } from 'es-toolkit/array'

import { BUILTIN_IO_FORMATS, IORegistry } from '@kalka/core/io'

const io = new IORegistry(BUILTIN_IO_FORMATS)

/** An exported Claude Design project. */
export const CLAUDE_DESIGN_EXTENSION = 'zip'

/** Read outside the registry: web pages import as layers, and a project is unpacked first. */
const IMPORTED_EXTENSIONS = ['html', 'htm', 'xhtml', CLAUDE_DESIGN_EXTENSION]

export const READABLE_EXTENSIONS = uniq([
  ...io.listReadableFormats().flatMap((format) => format.extensions),
  ...IMPORTED_EXTENSIONS
])

/** Extensions as a file input's `accept` attribute lists them. */
export function acceptedBy(extensions: string[]): string {
  return extensions.map((extension) => `.${extension}`).join(',')
}

/** Throws for a document in a format Kalka cannot read. */
export function assertReadable(fileName: string): void {
  const name = fileName.toLowerCase()
  const imported = IMPORTED_EXTENSIONS.some((extension) => name.endsWith(`.${extension}`))
  if (!imported && io.findReader(fileName) === null) {
    throw new Error(`Unsupported document format: ${fileName}`)
  }
}
