/**
 * The edge an alignment keyword packs boxes against. Chromium 158 answers `flow-end` for a computed
 * `flex-end`, where version 152 answers `flex-end`.
 */
export function edgeFromCSS(value: string | undefined): 'MIN' | 'MAX' | null {
  if (value === 'start' || value === 'flex-start' || value === 'flow-start') return 'MIN'
  if (value === 'end' || value === 'flex-end' || value === 'flow-end') return 'MAX'
  return null
}
