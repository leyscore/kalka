/** A piece of a file to replace. */
export interface Edit {
  start: number
  end: number
  text: string
}

/** Text with its edits made, the last first so that no place moves. */
export function edited(code: string, edits: readonly Edit[]): string {
  return edits
    .toSorted((one, other) => other.start - one.start)
    .reduce((text, { start, end, text: put }) => text.slice(0, start) + put + text.slice(end), code)
}

/** The first line that differs between two versions of a file, trimmed for reading. */
export function firstChange(before: string, after: string) {
  const [was, is] = [before.split('\n'), after.split('\n')]
  const line = Math.max(
    was.findIndex((text, at) => text !== is[at]),
    0
  )
  return { line: line + 1, before: was[line]?.trim() ?? '', after: is[line]?.trim() ?? '' }
}
