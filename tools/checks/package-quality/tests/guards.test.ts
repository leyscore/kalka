import { describe, expect, test } from 'bun:test'

import { guardErrors, guards, type Observation } from '#package-quality/guards'

const [built, , , promised] = guards
if (!built || !promised) throw new Error('Expected the guards of a built and a broken package')

const missing = 'exports["."].bun target is missing (./src/index.ts)'
const unresolved = "error: Cannot find module '@fixture/resolution' from '/tmp/[eval]'\n\nBun v1.4"

test('one guard promises Bun a source file that it does not ship', () => {
  expect(promised).toMatchObject({
    files: ['dist'],
    bunEntry: './src/index.ts',
    problems: [missing]
  })
})

describe('a guard', () => {
  test.each<[string, typeof built, Observation, string[]]>([
    ['accepts a sound package', built, { problems: [], failures: {} }, []],
    [
      'accepts the failure it expects',
      promised,
      { problems: [missing], failures: { bun: unresolved } },
      []
    ],
    [
      'notices checks that stay silent',
      promised,
      { problems: [], failures: {} },
      [`the inspection missed "${missing}"`, 'bun imported it']
    ],
    [
      'notices another failure than the one it expects',
      promised,
      { problems: [missing], failures: { bun: "error: Unexpected token '}'\nat [eval]" } },
      ["bun failed with: error: Unexpected token '}'"]
    ],
    [
      'notices failures of a sound package',
      built,
      { problems: ['main target is missing (./index.js)'], failures: { node: 'Error: x\n at y' } },
      [
        'the inspection reported "main target is missing (./index.js)"',
        'node failed with: Error: x'
      ]
    ]
  ])('%s', (_case, guard, observation, errors) => {
    expect(guardErrors(guard, observation)).toEqual(errors.map((it) => `${guard.about}: ${it}`))
  })
})
