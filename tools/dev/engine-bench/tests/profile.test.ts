import { describe, expect, test } from 'bun:test'

import { attributeProfile, stageOf, type CpuProfile } from '#engine-bench/profile'

const frame = (functionName: string, url = '') => ({ functionName, url })

/**
 * root → module load (outside the open)
 *      → createFigDocumentSession → decodeMessage (kiwi) → Map.set (native)
 *                                → convert (fig) → createNode (scene-graph)
 *                                → anonymous native frame
 */
const PROFILE: CpuProfile = {
  nodes: [
    { id: 1, callFrame: frame('(root)'), children: [2, 3] },
    { id: 2, callFrame: frame('moduleEvaluation', 'file:///repo/packages/fig/src/index.ts') },
    {
      id: 3,
      callFrame: frame(
        'createFigDocumentSession',
        'file:///repo/packages/fig/src/document/materialize.ts'
      ),
      children: [4, 6, 8]
    },
    {
      id: 4,
      callFrame: frame(
        'decodeMessage',
        'file:///repo/packages/kiwi/src/schema-runtime/interpreter.ts'
      ),
      children: [5]
    },
    { id: 5, callFrame: frame('set') },
    {
      id: 6,
      callFrame: frame('convert', 'file:///repo/packages/fig/src/node-change/convert.ts'),
      children: [7]
    },
    {
      id: 7,
      callFrame: frame(
        'createNode',
        'file:///repo/node_modules/.bun/x/node_modules/@kalka/scene-graph/../../packages/scene-graph/src/index.ts'
      )
    },
    { id: 8, callFrame: frame('(garbage collector)') }
  ],
  samples: [2, 5, 4, 7, 6, 8],
  timeDeltas: [5000, 1000, 1000, 2000, 3000, 500]
}

describe('attributeProfile', () => {
  test('charges each sample to the deepest known module, only while a document opens', () => {
    const breakdown = attributeProfile(PROFILE)
    expect(breakdown.totalMs).toBe(7.5)
    expect(breakdown.stages).toEqual({
      zip: 0,
      zstd: 0,
      kiwi: 2,
      conversion: 3.5,
      graph: 2,
      other: 0
    })
  })

  test('lists the busiest files first', () => {
    const [first] = attributeProfile(PROFILE).files
    expect(first).toEqual({
      stage: 'conversion',
      file: 'packages/fig/src/node-change/convert.ts',
      ms: 3
    })
  })
})

describe('stageOf', () => {
  test('names dependencies by package', () => {
    expect(
      stageOf('file:///r/node_modules/.bun/fflate@0.8.3/node_modules/fflate/esm/index.mjs')
    ).toBe('zip')
    expect(
      stageOf('file:///r/node_modules/.bun/fzstd@0.1.1/node_modules/fzstd/esm/index.mjs')
    ).toBe('zstd')
    expect(stageOf('file:///r/packages/core/dist/io/index.js')).toBe('conversion')
    expect(stageOf('file:///r/node_modules/valibot/dist/index.mjs')).toBeNull()
  })
})
