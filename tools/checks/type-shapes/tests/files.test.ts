import { expect, test } from 'bun:test'

import { inScratchFolder } from '@kalka/package-artifacts-tools/scratch'

import { isOurs, sourceFiles } from '../src/files.ts'

test.each([
  ['app/types.ts', true],
  ['tool.tsx', true],
  ['global.d.ts', false],
  ['checks/docs/node_modules/zod/types.ts', false],
  ['checks\\docs\\node_modules\\zod\\types.ts', false],
  ['dist/generated.ts', false],
  ['coverage/report.ts', false],
  ['.worktrees/review/src/types.ts', false]
])('%s is ours: %p', (file, ours) => {
  expect(isOurs(file)).toBe(ours)
})

test('only the source files of the given folders are read', async () => {
  const files = {
    'src/b.tsx': '',
    'src/a/a.ts': '',
    'src/a/a.vue': '',
    'src/env.d.ts': '',
    'src/node_modules/x/index.ts': '',
    'tests/a.test.ts': '',
    'scripts/build.ts': ''
  }
  expect(await inScratchFolder(files, (root) => sourceFiles(root, ['src', 'tests']))).toEqual([
    'src/a/a.ts',
    'src/b.tsx',
    'tests/a.test.ts'
  ])
})
