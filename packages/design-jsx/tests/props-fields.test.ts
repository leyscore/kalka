import { describe, expect, test } from 'bun:test'

import { fieldsFromProps } from '#design-jsx/fields'
import { designJSXProp } from '#design-jsx/index'

describe('property names', () => {
  test.each([
    ['w', { width: 64 }, 64],
    ['w', { width: 64, w: 32 }, 32],
    ['bg', { backgroundColor: 'white', fill: 'navy' }, 'navy']
  ] as const)('%s of %j is %p, from the first of its names that is set', (name, props, value) => {
    expect(designJSXProp(props, name)).toBe(value)
  })

  test('an attribute under any of its names wins over style', () => {
    const style = { width: '90px', height: '30px', borderRadius: 6 }
    const read = (props: Record<string, unknown>) => fieldsFromProps(props, false, 'NONE')
    expect(read({ style })).toMatchObject({ width: 90, height: 30, cornerRadius: 6 })
    expect(read({ style, width: 45 })).toMatchObject({ width: 45, height: 30, cornerRadius: 6 })
  })
})
