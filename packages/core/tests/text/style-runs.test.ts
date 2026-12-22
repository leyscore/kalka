import { describe, expect, test } from 'bun:test'

import type { CharacterStyleOverride, StyleRun } from '@kalka/scene-graph'

import {
  replacedCharacters,
  styledRange,
  type CharacterRange,
  type StyledText
} from '#core/text/style-runs'

const BOLD: CharacterStyleOverride = { fontWeight: 700 }
const ITALIC: CharacterStyleOverride = { italic: true }

const run = (start: number, length: number, style: CharacterStyleOverride): StyleRun => ({
  start,
  length,
  style
})

/** A text of some length, which is all that matters of its characters. */
const text = (length: number, ...styleRuns: StyleRun[]) => ({ text: '-'.repeat(length), styleRuns })
const range = (start: number, end: number) => ({ start, end })

describe('styling a range of characters', () => {
  test('cuts the runs it crosses and keeps what they set', () => {
    expect(styledRange(text(8, run(0, 6, BOLD)), range(2, 4), ITALIC)).toEqual([
      run(0, 2, BOLD),
      run(2, 2, { ...BOLD, ...ITALIC }),
      run(4, 2, BOLD)
    ])
  })

  test('joins neighbours that end up alike', () => {
    expect(styledRange(text(8, run(0, 2, BOLD), run(5, 3, BOLD)), range(2, 5), BOLD)).toEqual([
      run(0, 8, BOLD)
    ])
    const runs = styledRange(text(4, run(0, 2, BOLD)), range(2, 4), { fontSize: 12 })
    expect(runs).toEqual([run(0, 2, BOLD), run(2, 2, { fontSize: 12 })])
  })

  test('stops at the end of the text', () => {
    expect(styledRange(text(5), range(3, 9), BOLD)).toEqual([run(3, 2, BOLD)])
    expect(styledRange(text(5, run(4, 9, ITALIC)), range(0, 1), BOLD)).toEqual([
      run(0, 1, BOLD),
      run(4, 1, ITALIC)
    ])
  })

  test('gives overlapping runs the later one’s fields', () => {
    const runs = [run(0, 4, { ...BOLD, fontSize: 10 }), run(2, 4, { fontSize: 20 })]
    expect(styledRange(text(6, ...runs), range(0, 0), {})).toEqual([
      run(0, 2, { ...BOLD, fontSize: 10 }),
      run(2, 2, { ...BOLD, fontSize: 20 }),
      run(4, 2, { fontSize: 20 })
    ])
  })

  test('leaves the runs it was given alone', () => {
    const runs = [run(0, 4, BOLD)]
    styledRange(text(4, ...runs), range(1, 2), ITALIC)
    expect(runs).toEqual([run(0, 4, BOLD)])
  })
})

describe('replacing characters', () => {
  /** The runs once a range is replaced by `count` characters. */
  function replacedRuns(before: StyledText, at: CharacterRange, count: number): StyleRun[] {
    const inserted = '+'.repeat(count)
    const after = replacedCharacters(before, inserted, at)
    expect(after.text).toBe(before.text.slice(0, at.start) + inserted + before.text.slice(at.end))
    return after.styleRuns
  }

  test('gives the new ones the style of the first one replaced', () => {
    expect(replacedRuns(text(8, run(2, 3, BOLD)), range(2, 4), 5)).toEqual([run(2, 6, BOLD)])
    expect(replacedRuns(text(8, run(2, 3, BOLD)), range(1, 4), 2)).toEqual([run(3, 1, BOLD)])
  })

  test('moves the runs after them, and drops the ones that are gone', () => {
    const runs = [run(0, 1, ITALIC), run(3, 2, BOLD), run(6, 2, ITALIC)]
    expect(replacedRuns(text(8, ...runs), range(2, 5), 0)).toEqual([
      run(0, 1, ITALIC),
      run(3, 2, ITALIC)
    ])
  })

  test('carries on the last style at the end of the text', () => {
    expect(replacedRuns(text(5, run(3, 2, BOLD)), range(5, 5), 2)).toEqual([run(3, 4, BOLD)])
    expect(replacedRuns(text(0), range(0, 0), 3)).toEqual([])
  })
})
