import { describe, expect, test } from 'bun:test'

import type { CharacterStyleOverride, StyleRun } from '@kalka/scene-graph'

import { applyStyleToRange, replaceRangeInRuns } from '#core/text/style-runs'

const BOLD: CharacterStyleOverride = { fontWeight: 700 }
const ITALIC: CharacterStyleOverride = { italic: true }

const run = (start: number, length: number, style: CharacterStyleOverride): StyleRun => ({
  start,
  length,
  style
})

describe('styling a range of characters', () => {
  test('cuts the runs it crosses and keeps what they set', () => {
    expect(applyStyleToRange([run(0, 6, BOLD)], 2, 4, ITALIC, 8)).toEqual([
      run(0, 2, BOLD),
      run(2, 2, { ...BOLD, ...ITALIC }),
      run(4, 2, BOLD)
    ])
  })

  test('joins neighbours that end up alike', () => {
    expect(applyStyleToRange([run(0, 2, BOLD), run(5, 3, BOLD)], 2, 5, BOLD, 8)).toEqual([
      run(0, 8, BOLD)
    ])
    const runs = applyStyleToRange([run(0, 2, BOLD)], 2, 4, { fontSize: 12 }, 4)
    expect(runs).toEqual([run(0, 2, BOLD), run(2, 2, { fontSize: 12 })])
  })

  test('stops at the end of the text', () => {
    expect(applyStyleToRange([], 3, 9, BOLD, 5)).toEqual([run(3, 2, BOLD)])
    expect(applyStyleToRange([run(4, 9, ITALIC)], 0, 1, BOLD, 5)).toEqual([
      run(0, 1, BOLD),
      run(4, 1, ITALIC)
    ])
  })

  test('gives overlapping runs the later one’s fields', () => {
    const runs = [run(0, 4, { ...BOLD, fontSize: 10 }), run(2, 4, { fontSize: 20 })]
    expect(applyStyleToRange(runs, 0, 0, {}, 6)).toEqual([
      run(0, 2, { ...BOLD, fontSize: 10 }),
      run(2, 2, { ...BOLD, fontSize: 20 }),
      run(4, 2, { fontSize: 20 })
    ])
  })

  test('leaves the runs it was given alone', () => {
    const runs = [run(0, 4, BOLD)]
    applyStyleToRange(runs, 1, 2, ITALIC, 4)
    expect(runs).toEqual([run(0, 4, BOLD)])
  })
})

describe('replacing characters', () => {
  test('gives the new ones the style of the first one replaced', () => {
    expect(replaceRangeInRuns([run(2, 3, BOLD)], 2, 4, 5, 8)).toEqual([run(2, 6, BOLD)])
    expect(replaceRangeInRuns([run(2, 3, BOLD)], 1, 4, 2, 8)).toEqual([run(3, 1, BOLD)])
  })

  test('moves the runs after them, and drops the ones that are gone', () => {
    const runs = [run(0, 1, ITALIC), run(3, 2, BOLD), run(6, 2, ITALIC)]
    expect(replaceRangeInRuns(runs, 2, 5, 0, 8)).toEqual([run(0, 1, ITALIC), run(3, 2, ITALIC)])
  })

  test('carries on the last style at the end of the text', () => {
    expect(replaceRangeInRuns([run(3, 2, BOLD)], 5, 5, 2, 5)).toEqual([run(3, 4, BOLD)])
    expect(replaceRangeInRuns([], 0, 0, 3, 0)).toEqual([])
  })
})
