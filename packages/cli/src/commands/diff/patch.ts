import { bold, cyan, dim, green, ok, red } from '#cli/format'
import { print, printJSON, stop } from '#cli/output'

/** What the tools that compare two layers return. */
export interface Comparison {
  diff?: string | null
  message?: string
  error?: string
}

/** The color of a patch line, by how it starts; the first that fits. */
const LINE_COLORS = [
  ['+++', bold],
  ['---', bold],
  ['@@', cyan],
  ['+', green],
  ['-', red],
  ['', dim]
] as const

function colored(line: string): string {
  const color = LINE_COLORS.find(([start]) => line.startsWith(start))?.[1] ?? dim
  return color(line)
}

/** Prints a patch in color on a terminal, and as it is into a pipe, where it has to stay valid. */
export function printPatch(patch: string): void {
  print(process.stdout.isTTY ? patch.split('\n').map(colored).join('\n') : patch)
}

export function printComparison(comparison: Comparison, json: boolean | undefined): void {
  if (comparison.error) stop(comparison.error)
  if (json) printJSON(comparison)
  else if (comparison.diff) printPatch(comparison.diff)
  else print(ok(comparison.message ?? 'No differences found'))
}
