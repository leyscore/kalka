import { describe, expect, test } from 'bun:test'

import { processesOf, readRun } from '../src/plan.ts'

const files = { light: ['a', 'b'], heavy: ['x', 'y'] }

describe('the processes of a run', () => {
  test.each([
    { argv: [], processes: [['a', 'b']] },
    { argv: ['core', '--', '--parallel'], processes: [['a', 'b']] },
    { argv: ['--include-heavy'], processes: [['a', 'b'], ['x'], ['y']] },
    { argv: ['all', '--heavy-only', '--', '--timeout', '9'], processes: [['x'], ['y']] },
    { argv: ['--include-heavy', '--', '--coverage'], processes: [['a', 'b', 'x', 'y']] }
  ])('$argv', ({ argv, processes }) => {
    expect<unknown>(processesOf(readRun(argv), files)).toEqual(processes)
  })

  test('is empty without files', () => {
    expect(processesOf(readRun([]), { light: [], heavy: ['x'] })).toEqual([])
  })
})

test('what follows -- goes to bun', () => {
  const run = readRun(['fig', '--', '--timeout', '9', '--', 'z'])
  expect(run.group).toBe('fig')
  expect(run.bunArgs).toEqual(['--timeout', '9', '--', 'z'])
})

test.each([
  { argv: ['pen'], error: 'Unknown unit test group: pen' },
  { argv: ['toString'], error: 'Unknown unit test group' },
  { argv: ['fig', 'core'], error: 'one unit test group' },
  { argv: ['--heavy'], error: '--heavy' }
])('refuses $argv', ({ argv, error }) => {
  expect(() => readRun(argv)).toThrow(error)
})
