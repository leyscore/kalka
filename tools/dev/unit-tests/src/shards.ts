import { existsSync } from 'node:fs'
import path from 'node:path'

import { resolveWorkspaceRoot } from '@kalka/package-artifacts-tools'

/** The canonical homes of packages. */
const packages = (...owners: string[]) => owners.map((owner) => `packages/${owner}/tests`)
/** Folders that wait in `tests/engine` for their move to their owner. */
const engine = (...areas: string[]) => areas.map((area) => `tests/engine/${area}`)

/**
 * The folders of tests of each group, which CI runs side by side. A group follows an owner of
 * `packages/docs/development/testing.md`: its canonical home, then what `tests/engine` still
 * holds for it, so that moving a file changes nothing here. A home may not exist yet.
 */
export const UNIT_TEST_GROUPS = {
  app: ['tests/app', 'tests/integration', ...engine('acp', 'app', 'collab', 'tauri')],
  cli: [...packages('cli'), ...engine('cli')],
  desktop: ['electron/tests', 'extension/tests'],
  core: [
    ...packages('core'),
    ...engine('clipboard', 'color', 'core', 'icons', 'layout', 'lint', 'text', 'tools', 'vector')
  ],
  dom: [...packages('emit', 'design-jsx', 'dom-css', 'pen'), ...engine('dom-css', 'pen')],
  fig: [...packages('engine', 'fig', 'kiwi'), ...engine('figma', 'io', 'kiwi')],
  mcp: [...packages('mcp'), ...engine('mcp')],
  // Core owns these too, but the tests of the canvas read large files.
  render: engine('render'),
  'scene-graph': [
    ...packages('scene-graph'),
    ...engine('geometry', 'hit-test', 'scene-graph', 'snap')
  ],
  vue: [...packages('vue'), ...engine('vue')]
} satisfies Record<string, string[]>

export type UnitTestGroup = keyof typeof UNIT_TEST_GROUPS | 'all'

/** Real files of tens of megabytes: reading one takes gigabytes, so its tests are heavy. */
export const LARGE_FIXTURES = ['material3.fig', 'nuxtui.fig'] as const

const FIG_FORMAT = 'packages/core/tests/io/formats/fig'

/** Files and folders (with a final slash) of tests that need a process of their own. */
const HEAVY = [
  `${FIG_FORMAT}/import/stale-overrides.test.ts`,
  ...['exhaustive', 'glyph-blob', 'variables'].map(
    (name) => `${FIG_FORMAT}/roundtrip/${name}.test.ts`
  ),
  'packages/fig/tests/node-change/engine-parity-large.test.ts',
  ...engine(
    'clipboard/fixtures/',
    'io/fig/export/text.test.ts',
    'io/fig/export/worker.test.ts',
    'io/fig/heavy/',
    'io/fig/import/group-reclassify.test.ts',
    'layout/auto-layout/text/measurement.test.ts',
    'render/canvas/cache.test.ts'
  ),
  'tests/integration/fig-import/'
]

/** Whether quick runs leave out a file, given from the root of the repository. */
export function isHeavy(file: string): boolean {
  return HEAVY.some((entry) => (entry.endsWith('/') ? file.startsWith(entry) : file === entry))
}

export function isUnitTestGroup(name: string): name is UnitTestGroup {
  return name === 'all' || Object.hasOwn(UNIT_TEST_GROUPS, name)
}

export function groupFolders(group: UnitTestGroup): string[] {
  return group === 'all' ? Object.values(UNIT_TEST_GROUPS).flat() : UNIT_TEST_GROUPS[group]
}

/** The files of a group, sorted: those that can share a process, and those that cannot. */
export async function unitTests(
  group: UnitTestGroup
): Promise<{ light: string[]; heavy: string[] }> {
  const root = await resolveWorkspaceRoot(import.meta.dir)
  const pattern = new Bun.Glob('**/*.test.ts')
  const homes = groupFolders(group).filter((folder) => existsSync(path.join(root, folder)))
  const found = await Promise.all(
    homes.map(async (home) => {
      const files = await Array.fromAsync(pattern.scan({ cwd: path.join(root, home) }))
      return files.map((file) => `${home}/${file.replaceAll('\\', '/')}`)
    })
  )
  const files = found.flat().sort()
  return {
    light: files.filter((file) => !isHeavy(file)),
    heavy: files.filter(isHeavy)
  }
}
