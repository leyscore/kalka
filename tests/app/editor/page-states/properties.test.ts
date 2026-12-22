import { describe, expect, test } from 'bun:test'

import {
  offeredProperties,
  typedProperty,
  typedValue,
  valueToType
} from '@/app/editor/page-states/properties'

describe('the properties of a state', () => {
  test('are offered once, by either name of the background', () => {
    const hover = { media: [], pseudo: null }
    expect(offeredProperties(hover, [])).toContain('background-color')
    expect(offeredProperties(hover, ['background', 'opacity'])).not.toContain('background-color')
    expect(offeredProperties(hover, ['background', 'opacity'])).not.toContain('opacity')
    expect(offeredProperties({ media: [{}], pseudo: null }, [])).toContain('width')
    expect(offeredProperties({ media: [], pseudo: 'before' }, [])[0]).toBe('content')
  })

  test('are read as they are typed', () => {
    expect(typedProperty(' Letter-Spacing : 1px; ')).toEqual({
      name: 'letter-spacing',
      value: '1px'
    })
    expect(typedProperty('--Gap: 2px')?.name).toBe('--Gap')
    for (const wrong of ['', 'color', 'color:', ': red', 'color: red; top: 0'])
      expect(typedProperty(wrong)).toBeNull()
  })

  test('take a text to draw without its quotes', () => {
    expect(valueToType('content', '"→"')).toBe('→')
    expect(typedValue('content', ' new ')).toBe('"new"')
    for (const code of ['none', 'attr(title)', '"a" counter(b)', '""', '"none"']) {
      expect(valueToType('content', code)).toBe(code)
      expect(typedValue('content', code)).toBe(code)
    }
    expect(typedValue('width', ' 100% ')).toBe('100%')
  })
})
