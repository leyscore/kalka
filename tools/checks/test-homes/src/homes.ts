import { difference, partition } from 'es-toolkit'

import { UNIT_TEST_GROUPS } from '@kalka/unit-tests-tools/shards'

/** Where tests lived before each package had its own; what is left there moves out. */
const SHARED = 'tests/engine/'

export const LIST = 'tools/checks/test-homes/engine-baseline.txt'

const LIST_HEADER = `\
# Unit tests still under tests/engine, the migration debt from
# packages/docs/development/testing.md. New tests go to the owner's canonical
# home; remove a line here when its file moves. Regenerate with
# \`bun tools/checks/test-homes/src/index.ts --write\`.
`

export function formatList(tests: readonly string[]): string {
  return `${LIST_HEADER}${tests.toSorted().join('\n')}\n`
}

export function parseList(text: string): string[] {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '' && !line.startsWith('#'))
}

/** All the tests in the shared folder, even those that no test group runs. */
export async function sharedTests(root: string): Promise<string[]> {
  const files = await Array.fromAsync(new Bun.Glob(`${SHARED}**/*.test.ts`).scan({ cwd: root }))
  return files.map((file) => file.replaceAll('\\', '/')).sort()
}

/** The folder of the owner of a shared test, which the groups of unit tests tell. */
export function homeOf(test: string): string | undefined {
  for (const folders of Object.values<readonly string[]>(UNIT_TEST_GROUPS)) {
    const [shared, own] = partition([...folders], (folder) => folder.startsWith(SHARED))
    if (shared.some((folder) => test.startsWith(`${folder}/`))) return own[0]
  }
  return undefined
}

/** The list of shared tests can only get shorter: it must name all of them, and nothing else. */
export function homeErrors(tests: string[], listed: string[]): string[] {
  return [
    ...difference(tests, listed).map((test) => {
      const home = homeOf(test) ?? "the owner's canonical home"
      return `${test} is a new test under tests/engine; put it under ${home} instead`
    }),
    ...difference(listed, tests).map(
      (test) => `${test} no longer exists; remove it from the baseline`
    )
  ]
}
