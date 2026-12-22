import { parseArgs } from 'node:util'

import { isUnitTestGroup, UNIT_TEST_GROUPS, type UnitTestGroup, type unitTests } from './shards.ts'

export interface UnitTestRun {
  group: UnitTestGroup
  runsLight: boolean
  runsHeavy: boolean
  /** What `bun test` gets unchanged. */
  bunArgs: string[]
}

/** What to run, from the command line. Whatever follows `--` is for `bun test`. */
export function readRun(argv: readonly string[]): UnitTestRun {
  const end = argv.includes('--') ? argv.indexOf('--') : argv.length
  const { positionals, values } = parseArgs({
    args: argv.slice(0, end),
    allowPositionals: true,
    options: { 'include-heavy': { type: 'boolean' }, 'heavy-only': { type: 'boolean' } }
  })
  const [group = 'all', ...extra] = positionals
  if (!isUnitTestGroup(group)) {
    const groups = [...Object.keys(UNIT_TEST_GROUPS), 'all'].join(', ')
    throw new Error(`Unknown unit test group: ${group}. Expected one of: ${groups}`)
  }
  if (extra.length > 0)
    throw new Error(`Expected one unit test group, not also ${extra.join(', ')}`)
  const heavyOnly = values['heavy-only'] ?? false
  return {
    group,
    runsLight: !heavyOnly,
    runsHeavy: heavyOnly || (values['include-heavy'] ?? false),
    bunArgs: argv.slice(end + 1)
  }
}

/**
 * The files of each process. Light files share the first. A heavy one gets its own: alone it can
 * take several gigabytes, and a shared process would keep what the earlier ones left. Coverage
 * is counted by process, so measuring it takes a single one.
 */
export function processesOf(
  run: UnitTestRun,
  { light, heavy }: Awaited<ReturnType<typeof unitTests>>
): string[][] {
  const shared = run.runsLight ? light : []
  const alone = run.runsHeavy ? heavy : []
  const processes = run.bunArgs.some((arg) => arg.startsWith('--coverage'))
    ? [[...shared, ...alone]]
    : [shared, ...alone.map((file) => [file])]
  return processes.filter((files) => files.length > 0)
}
