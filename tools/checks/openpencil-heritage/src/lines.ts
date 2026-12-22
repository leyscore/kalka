/** What of a source file is compared with OpenPencil's: its lines, whatever their spacing. */

/** Shorter lines (`}`, `return x`, `</div>`) are too common to say where code came from. */
export const MIN_LINE_LENGTH = 12

const SOURCE_EXTENSION = /\.(?:[cm]?[jt]sx?|vue|css|rs)$/

export interface SourceFile {
  path: string
  source: string
}

export function isSourcePath(path: string): boolean {
  return SOURCE_EXTENSION.test(path) && !path.split('/').includes('node_modules')
}

export function normalizeLine(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim()
}

/** The lines of `text` long enough to compare, each with its whitespace runs collapsed. */
export function significantLines(text: string): string[] {
  return text
    .split('\n')
    .map(normalizeLine)
    .filter((line) => line.length >= MIN_LINE_LENGTH)
}
