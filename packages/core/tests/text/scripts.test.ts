import { beforeAll, describe, expect, test } from 'bun:test'

import { loadFixtureFont, loadInter, textLayer } from '#core-tests/helpers/text'

import type { SceneNode } from '@kalka/scene-graph'

import { textFallbackScriptsWithoutCoverage, textNeededFallbackScripts } from '#core/text/coverage'
import { fontFallbackEntry } from '#core/text/fallbacks'

const LATIN = 'Scripts Latin'
const HAN = 'Scripts Han'

beforeAll(async () => {
  await loadInter(LATIN)
  await loadFixtureFont(HAN, 'NotoSansSC-Regular.ttf')
})

const needed = (text: string, props: Partial<SceneNode> = {}) =>
  textNeededFallbackScripts(textLayer(text, { fontFamily: LATIN, fontWeight: 400, ...props }))

describe('the scripts a text needs another font for', () => {
  test('are told by its characters', () => {
    expect(needed('Hello, é ◆')).toEqual([])
    expect(needed('你好')).toEqual(['cjk-sc'])
    expect(needed('繁體')).toEqual(['cjk-tc'])
    expect(needed('こんにちは')).toEqual(['cjk-jp'])
    expect(needed('환경설정')).toEqual(['cjk-kr'])
    expect(needed('A𠀀B')).toEqual(['cjk-sc'])
    expect(needed('مرحبا ✕')).toEqual(['arabic', 'symbols'])
  })

  test('are written one way when a character says which Chinese it is', () => {
    expect(needed('中文繁體')).toEqual(['cjk-tc'])
  })

  test('follow the language of the text and of its runs', () => {
    const styleRuns = [{ start: 1, length: 1, style: { textLanguage: 'zh-Hant-TW' } }]
    expect(needed('骨骨', { textLanguage: 'ja-JP', styleRuns })).toEqual(['cjk-jp', 'cjk-tc'])
  })

  test('are those the font of each run lacks, past characters of two units', () => {
    expect(needed('😀你', { fontFamily: HAN })).toEqual([])
    const styleRuns = [{ start: 2, length: 1, style: { fontFamily: LATIN } }]
    expect(needed('😀你', { fontFamily: HAN, styleRuns })).toEqual(['cjk-sc'])
  })

  test('are none for a font not loaded yet, unless asked whatever the font has', () => {
    const layer = textLayer('你好', { fontFamily: 'Not Loaded' })
    expect(textNeededFallbackScripts(layer)).toEqual([])
    expect(textFallbackScriptsWithoutCoverage(layer)).toEqual(['cjk-sc'])
  })
})

describe('the fonts a script falls back to', () => {
  test('start with the one the system comes with', () => {
    const first = (script: Parameters<typeof fontFallbackEntry>[0]) =>
      ['Mozilla/5.0 (Macintosh)', 'Mozilla/5.0 (Windows NT 10.0)', 'X11; Linux x86_64'].map(
        (userAgent) => fontFallbackEntry(script, userAgent).localFamilies[0]
      )
    expect(first('cjk-sc')).toEqual(['PingFang SC', 'Microsoft YaHei', 'Noto Sans CJK SC'])
    expect(first('cjk-tc')).toEqual(['PingFang TC', 'Microsoft JhengHei', 'Noto Sans CJK TC'])
    expect(first('cjk-jp')).toEqual(['Hiragino Sans', 'Yu Gothic', 'Noto Sans CJK JP'])
    expect(first('cjk-kr')).toEqual(['Apple SD Gothic Neo', 'Malgun Gothic', 'Noto Sans CJK KR'])
  })

  test('can be downloaded for every script', () => {
    const online = (script: Parameters<typeof fontFallbackEntry>[0]) =>
      fontFallbackEntry(script).remoteFamilies[0]
    expect(online('cjk')).toBe('Noto Sans SC')
    expect(online('cjk-tc')).toBe('Noto Sans TC')
    expect(online('arabic')).toBe('Noto Naskh Arabic')
    expect(online('symbols')).toBe('Noto Sans Symbols 2')
  })
})
