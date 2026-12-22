import { describe, expect, test } from 'bun:test'

import { testId, testIdSelector, toolbarFlyoutItemTestId, toolbarToolTestId } from '@kalka/vue'

describe('names tests find elements by', () => {
  test('a selector keeps a name as written', () => {
    for (const name of ['layer-row', 'Frame 1', '1st', '-', 'é/ü:[x]'])
      expect(testIdSelector(name)).toBe(`[data-test-id="${name}"]`)
  })

  test('a selector escapes what would end or break its quotes', () => {
    expect(testIdSelector('say "hi"')).toBe('[data-test-id="say \\22 hi\\22 "]')
    expect(testIdSelector('a\\b')).toBe('[data-test-id="a\\5c b"]')
    expect(testIdSelector('two\nlines')).toBe('[data-test-id="two\\a lines"]')
  })

  test('an element without a name gets no attribute', () => {
    expect(testId('zoom')).toEqual({ 'data-test-id': 'zoom' })
    expect(testId(null)).toEqual({})
  })

  test('every toolbar tool has its own name, on the desktop and on mobile', () => {
    const names = [false, true].flatMap((mobile) =>
      ['FRAME', 'STAR'].flatMap((tool) => [
        toolbarToolTestId(tool, mobile),
        toolbarFlyoutItemTestId(tool, mobile)
      ])
    )
    expect(new Set(names).size).toBe(names.length)
  })
})
