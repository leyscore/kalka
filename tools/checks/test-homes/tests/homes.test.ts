import { expect, test } from 'bun:test'

import { inScratchFolder } from '@kalka/package-artifacts-tools/scratch'

import { formatList, homeErrors, homeOf, parseList, sharedTests } from '../src/homes.ts'

test.each([
  ['tests/engine/scene-graph/node.test.ts', 'packages/scene-graph/tests'],
  ['tests/engine/color/profile/icc.test.ts', 'packages/core/tests'],
  ['tests/engine/app/tabs.test.ts', 'tests/app'],
  ['tests/engine/nowhere/x.test.ts', undefined]
])('the home of %s is %p', (file, home) => {
  expect(homeOf(file)).toBe(home)
})

test('a list keeps its explanation and comes back sorted', () => {
  const text = formatList(['b.test.ts', 'a.test.ts'])
  expect(text).toStartWith('# Unit tests still under tests/engine')
  expect(parseList(`${text}\n  \n`)).toEqual(['a.test.ts', 'b.test.ts'])
})

test('shared tests are found however deep they are', async () => {
  const files = {
    'tests/engine/io/b.test.ts': '',
    'tests/engine/a.test.ts': '',
    'tests/engine/io/helpers.ts': '',
    'tests/app/c.test.ts': ''
  }
  expect(await inScratchFolder(files, sharedTests)).toEqual([
    'tests/engine/a.test.ts',
    'tests/engine/io/b.test.ts'
  ])
})

test('the list only gets shorter', () => {
  const known = 'tests/engine/io/known.test.ts'
  expect(homeErrors([known], [known])).toEqual([])
  expect(homeErrors([known, 'tests/engine/scene-graph/new.test.ts'], [known])).toEqual([
    'tests/engine/scene-graph/new.test.ts is a new test under tests/engine; put it under packages/scene-graph/tests instead'
  ])
  expect(homeErrors(['tests/engine/nowhere/new.test.ts'], [])).toEqual([
    "tests/engine/nowhere/new.test.ts is a new test under tests/engine; put it under the owner's canonical home instead"
  ])
  expect(homeErrors([], [known])).toEqual([
    `${known} no longer exists; remove it from the baseline`
  ])
})
