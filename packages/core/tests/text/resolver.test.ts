import { describe, expect, test } from 'bun:test'

import { compact } from 'es-toolkit/array'

import {
  FontResolver,
  fontCoverageDemand,
  missingGlyphOccurrences,
  missingGlyphsByScript,
  type FontCandidateSource,
  type FontResolutionDemand,
  type FontResolutionSettled
} from '#core/text/resolver'

const demandOf = (key: string, ...sources: FontCandidateSource[]): FontResolutionDemand => ({
  key,
  candidates: sources.map((source) => ({ family: 'Example', style: 'Regular', source }))
})

/** A resolver whose loads wait until they are answered. */
function heldResolver() {
  const answers: Array<(loaded: boolean) => void> = []
  const resolver = new FontResolver(
    () =>
      new Promise((resolve) => {
        answers.push(resolve)
      })
  )
  return { resolver, answers }
}

describe('getting a font', () => {
  test('tries each place in turn until one has it', async () => {
    const tried: string[] = []
    const resolver = new FontResolver(async ({ source }) => {
      tried.push(source)
      return source === 'cache'
    })
    const demand = demandOf('face', 'registered', 'local', 'cache', 'remote')
    const settled = await resolver.demand(demand)
    expect(tried).toEqual(['registered', 'local', 'cache'])
    expect(settled).toMatchObject({ state: 'loaded', candidate: { source: 'cache' } })
    expect(resolver.state(demand)).toBe(settled)
  })

  test('happens once for all who ask, who are told with their layers', async () => {
    const { resolver, answers } = heldResolver()
    const demand = demandOf('shared', 'remote')
    const told: Array<[string, readonly string[]]> = []
    const canvas: FontResolutionSettled = ({ state }, ids) => void told.push([state, ids])
    const other: FontResolutionSettled = ({ state }, ids) => void told.push([state, ids])

    const first = resolver.demand(demand, canvas, 'title')
    expect(resolver.demand(demand, canvas, 'label')).toBe(first)
    void resolver.demand(demand, other)
    expect(answers).toHaveLength(1)
    expect(resolver.state(demand).state).toBe('loading')

    answers[0](true)
    await first
    expect(told).toEqual([
      ['loaded', ['title', 'label']],
      ['loaded', []]
    ])
    await resolver.demand(demand, canvas, 'late')
    expect(told).toHaveLength(2)
  })

  test('is exhausted when no place has the font, and failed when one breaks', async () => {
    const nowhere = new FontResolver(() => Promise.resolve(false))
    expect(await nowhere.demand(demandOf('gone', 'local', 'remote'))).toEqual({
      key: 'gone',
      state: 'exhausted'
    })
    const error = new Error('offline')
    const broken = new FontResolver(() => Promise.reject(error))
    expect(await broken.demand(demandOf('broken', 'local', 'remote'))).toMatchObject({
      state: 'failed',
      candidate: { source: 'local' },
      error
    })
  })

  test('starts over after a reset, whose late answer no longer counts', async () => {
    const { resolver, answers } = heldResolver()
    const demand = demandOf('again', 'remote')
    const stale = resolver.demand(demand)
    resolver.reset(demand)
    expect(resolver.state(demand).state).toBe('idle')
    const fresh = resolver.demand(demand)
    answers[0](true)
    expect((await stale).state).toBe('idle')
    expect(resolver.state(demand).state).toBe('loading')
    answers[1](false)
    expect((await fresh).state).toBe('exhausted')
  })

  test('can be given up on, but not while it is under way', async () => {
    const { resolver, answers } = heldResolver()
    const demand = demandOf('useless', 'remote')
    const loading = resolver.demand(demand)
    resolver.exhaust(demand)
    expect(resolver.state(demand).state).toBe('loading')
    answers[0](true)
    await loading
    resolver.exhaust(demand)
    expect((await resolver.demand(demand)).state).toBe('exhausted')
  })

  test('tells listeners of every step until they leave', async () => {
    const resolver = new FontResolver(({ source }) => Promise.resolve(source === 'remote'))
    const steps: string[] = []
    const leave = resolver.subscribe((event, { state, candidate }) => {
      steps.push(compact([event, state, candidate?.source]).join(' '))
    })
    const demand = demandOf('watched', 'local', 'cache', 'remote')
    await resolver.demand(demand)
    resolver.reset(demand)
    leave()
    await resolver.demand(demand)
    expect(steps).toEqual([
      'started loading',
      'progressed loading local',
      'progressed loading cache',
      'settled loaded remote',
      'reset idle'
    ])
  })
})

const NO_GLYPH = 0

/** A line shaped from glyphs, each with where its character starts. */
const line = (last: number, glyphs: Array<[glyph: number, offset: number]>) => ({
  textRange: { last },
  runs: [
    {
      glyphs: Uint16Array.from(glyphs, ([glyph]) => glyph),
      offsets: Uint32Array.from(glyphs, ([, offset]) => offset)
    }
  ]
})

describe('the characters shaping found no glyph for', () => {
  test('are found by offsets in bytes', () => {
    const shaped = line(6, [
      [12, 0],
      [NO_GLYPH, 1],
      [13, 5]
    ])
    expect(missingGlyphOccurrences('A𠀀B', [shaped])).toEqual([{ character: '𠀀', utf16Start: 1 }])
  })

  test('are found by offsets in UTF-16 units', () => {
    const shaped = line(3, [
      [12, 0],
      [13, 1],
      [NO_GLYPH, 2]
    ])
    expect(missingGlyphOccurrences('éAB', [shaped])).toEqual([{ character: 'B', utf16Start: 2 }])
  })

  test('are none when every glyph was found', () => {
    expect(
      missingGlyphOccurrences('你好', [
        line(6, [
          [1, 0],
          [2, 3]
        ])
      ])
    ).toEqual([])
  })

  test('go by script, in the language of the text around them', () => {
    const node = {
      textLanguage: 'ja-JP',
      styleRuns: [{ start: 1, length: 1, style: { textLanguage: 'zh-Hant' } }]
    }
    const missing = Array.from('骨骨✕a', (character, utf16Start) => ({ character, utf16Start }))
    expect([...missingGlyphsByScript(missing, node)]).toEqual([
      ['cjk-jp', ['骨']],
      ['cjk-tc', ['骨']],
      ['symbols', ['✕']]
    ])
  })

  test('each make a demand of their own', () => {
    const key = (...characters: string[]) => fontCoverageDemand('cjk-sc', characters).key
    expect(key('你')).toBe(key('你'))
    expect(key('你')).not.toBe(key('𠀀'))
  })
})
