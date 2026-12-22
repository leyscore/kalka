import { describe, expect, test } from 'bun:test'

import { DESIGN_JSX_SUPPORTED_PROPERTIES, transformDesignJSXExpression } from '#design-jsx/index'

test.each([
  'name',
  'componentId',
  'backgroundColor',
  'columnGap',
  'cornerSmoothing',
  'textDecoration'
])('%s is an attribute, though the reference may name it otherwise', (attribute) => {
  expect(DESIGN_JSX_SUPPORTED_PROPERTIES).toContain(attribute)
})

describe('design JSX is compiled', () => {
  test('from elements', () => {
    const code = transformDesignJSXExpression('<Frame><Rect /></Frame>')
    for (const call of ['__h(Frame', '__h(Rect']) expect(code).toContain(call)
  })

  test('from declarations with an element after them, which is what they draw', () => {
    const declaration = 'const Tag = ({ label }) => <Text>{label}</Text>'
    const code = transformDesignJSXExpression(`${declaration}\n<Tag label="New" />`)
    expect(code).toMatch(/const Tag = [^]*return \(__h\(Tag/)
  })

  test('not from declarations that draw nothing', () => {
    expect(() => transformDesignJSXExpression('const size = 12')).toThrow()
  })
})
