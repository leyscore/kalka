import { describe, expect, test } from 'bun:test'

import { fontFamilyFromCSS, isGenericFontFamily } from '@kalka/scene-graph/css'

describe('fontFamilyFromCSS', () => {
  test('keeps the first family, unquoted', () => {
    expect(fontFamilyFromCSS('"Space Grotesk", Inter, sans-serif')).toBe('Space Grotesk')
    expect(fontFamilyFromCSS("'Inter'")).toBe('Inter')
  })

  test('reads a system stack as system-ui, which Chromium draws', () => {
    expect(fontFamilyFromCSS('-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif')).toBe(
      'system-ui'
    )
    expect(fontFamilyFromCSS('BlinkMacSystemFont, sans-serif')).toBe('system-ui')
    expect(fontFamilyFromCSS('system-ui, sans-serif')).toBe('system-ui')
  })

  test("reads Apple's face as system-ui when the stack falls back to it", () => {
    expect(fontFamilyFromCSS('"SF Pro Text", -apple-system, sans-serif')).toBe('system-ui')
    expect(fontFamilyFromCSS("'SF Pro Display', 'Helvetica Neue', system-ui")).toBe('system-ui')
    expect(fontFamilyFromCSS('"SF Pro Text"')).toBe('SF Pro Text')
    expect(fontFamilyFromCSS('Inter, -apple-system, sans-serif')).toBe('Inter')
  })

  test('names nothing for an empty list', () => {
    expect(fontFamilyFromCSS('  ')).toBeUndefined()
  })
})

describe('isGenericFontFamily', () => {
  test('knows the keyword families and the engine aliases of system-ui', () => {
    for (const family of ['sans-serif', 'system-ui', 'ui-monospace', '-apple-system'])
      expect(isGenericFontFamily(family)).toBe(true)
    for (const family of ['Inter', 'SF Pro Display', 'Serif Display'])
      expect(isGenericFontFamily(family)).toBe(false)
  })
})
