import { expect, test } from 'bun:test'

import { inScratchFolder } from '@kalka/package-artifacts-tools/scratch'

import { guideErrors, guidesNamedIn, guidesOf } from '../src/guides.ts'

test('a guide is named by its path between backticks', () => {
  const map = [
    '| `packages/core` | Core | `packages/core/AGENTS.md`, `src/AGENTS.md` |',
    'See `src/AGENTS.md` again, and `AGENTS.md` for the rest.',
    'Not guides: `src/README.md`, tests/AGENTS.md'
  ]
  expect(guidesNamedIn(map.join('\n'))).toEqual(['packages/core/AGENTS.md', 'src/AGENTS.md'])
})

test('guides are found in the folders of the repository only', async () => {
  const files = {
    'AGENTS.md': 'Read `src/AGENTS.md`.',
    'src/AGENTS.md': '',
    'packages/core/AGENTS.md': '',
    'packages/core/node_modules/x/AGENTS.md': '',
    'scratch/AGENTS.md': '',
    '.claude/worktrees/other/src/AGENTS.md': ''
  }
  expect(await inScratchFolder(files, guidesOf)).toEqual({
    found: ['packages/core/AGENTS.md', 'src/AGENTS.md'],
    listed: ['src/AGENTS.md']
  })
})

test('the root guide names every other one, and only those', () => {
  const same = ['src/AGENTS.md']
  expect(guideErrors({ found: same, listed: same })).toEqual([])
  expect(guideErrors({ found: ['core/AGENTS.md'], listed: ['vue/AGENTS.md'] })).toEqual([
    'core/AGENTS.md is not listed in the root AGENTS.md map',
    'Root AGENTS.md references missing guide vue/AGENTS.md'
  ])
})

test('the root guide must exist', async () => {
  const guides = await inScratchFolder({ 'src/AGENTS.md': '' }, guidesOf)
  expect(guideErrors(guides)).toEqual(['Missing root AGENTS.md'])
})
