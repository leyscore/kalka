/** Which pairs of layers to look at. */
export const VALID_OVERLAP_SCOPES = [
  'all',
  'same-parent',
  'cross-parent',
  'top-level',
  'inside-parent'
] as const
export type OverlapScope = (typeof VALID_OVERLAP_SCOPES)[number]

export const VALID_OVERLAP_CATEGORIES = ['sibling-overlap', 'parent-overflow', 'overlay'] as const
export type OverlapCategory = (typeof VALID_OVERLAP_CATEGORIES)[number]

/** Worst first. */
export const VALID_OVERLAP_SEVERITIES = ['critical', 'major', 'minor', 'info'] as const
export type OverlapSeverity = (typeof VALID_OVERLAP_SEVERITIES)[number]

/** The known word that `raw` spells, whatever its case and the spaces around it. */
function knownWord<Word extends string>(
  words: readonly Word[],
  raw: string | undefined
): Word | undefined {
  const wanted = raw?.trim().toLowerCase()
  return words.find((word) => word === wanted)
}

export function parseOverlapScope(raw: string | undefined): OverlapScope | undefined {
  return knownWord(VALID_OVERLAP_SCOPES, raw)
}

export function parseOverlapSeverity(raw: string | undefined): OverlapSeverity | undefined {
  return knownWord(VALID_OVERLAP_SEVERITIES, raw)
}

/** The known categories of a comma-separated list, or `undefined` when it names none. */
export function parseOverlapCategories(raw: string | undefined): OverlapCategory[] | undefined {
  const known = (raw ?? '').split(',').flatMap((part) => {
    const category = knownWord(VALID_OVERLAP_CATEGORIES, part)
    return category ? [category] : []
  })
  return known.length > 0 ? known : undefined
}

/** 0 for the worst severity, so a lower rank is more serious. */
export function severityRank(severity: OverlapSeverity): number {
  return VALID_OVERLAP_SEVERITIES.indexOf(severity)
}
