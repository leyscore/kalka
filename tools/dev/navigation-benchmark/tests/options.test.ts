import { expect, test } from 'bun:test'
import path from 'node:path'

import { readCompareOptions, readRunOptions } from '../src/options.ts'

const REQUIRED = ['--url', 'http://localhost:1420/', '--gesture', 'pinch.json']

test('a run has defaults for what is not asked', () => {
  expect(readRunOptions(REQUIRED)).toMatchObject({
    gesture: path.resolve('pinch.json'),
    output: path.resolve('artifacts/navigation-benchmark'),
    mode: 'cdp',
    scenario: 'light',
    'no-trace': false
  })
})

test('a run can change a layer of a document', () => {
  const change = ['--mutate-node', '0:5', '--mutate-opacity', '0.11', '--replay-after-mutation']
  const document = ['--scenario', 'current-document', '--document', 'a.fig']
  expect(readRunOptions([...REQUIRED, ...document, ...change])).toMatchObject({
    document: path.resolve('a.fig'),
    'mutate-node': '0:5',
    'mutate-opacity': 0.11,
    'replay-after-mutation': true
  })
})

test.each([
  { args: ['--mode', 'mouse'], error: '--mode' },
  { args: ['--scenario', 'huge'], error: '--scenario' },
  { args: ['--scenario', 'current-document'], error: 'go together' },
  { args: ['--document', 'a.fig'], error: 'go together' },
  { args: ['--mutate-opacity', '0.5'], error: 'go together' },
  { args: ['--mutate-node', '0:5', '--mutate-opacity', 'half'], error: '--mutate-opacity' },
  { args: ['--no-traces'], error: '--no-traces' }
])('a run refuses $args', ({ args, error }) => {
  expect(() => readRunOptions([...REQUIRED, ...args])).toThrow(error)
})

test('a comparison needs two runs', () => {
  expect(() => readCompareOptions(['--baseline', 'a.json'])).toThrow('--candidate')
})
