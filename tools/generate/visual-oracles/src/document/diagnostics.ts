import { groupBy } from 'es-toolkit'

import type { InstancePathDiagnostic } from '@kalka/fig/instance-overrides'

/** Counts repeats of the same unresolved path, most frequent first; it drops no distinct one. */
export function groupDiagnostics(diagnostics: readonly InstancePathDiagnostic[]) {
  const repeats = groupBy(diagnostics, ({ ownerId, mainComponentId, path, reason }) =>
    JSON.stringify([ownerId, mainComponentId, path, reason])
  )
  return Object.values(repeats)
    .map((group) => ({ ...group[0], occurrences: group.length }))
    .toSorted((a, b) => b.occurrences - a.occurrences)
}
