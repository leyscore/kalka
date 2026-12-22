import { staleMessage, staleReferences } from '#authoring-reference/artifacts'

import { resolveWorkspaceRoot } from '@kalka/package-artifacts-tools'

const problem = staleMessage(await staleReferences(await resolveWorkspaceRoot(import.meta.dir)))
if (problem !== null) {
  console.error(problem)
  process.exitCode = 1
}
