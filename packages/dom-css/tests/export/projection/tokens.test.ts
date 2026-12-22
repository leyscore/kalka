import { describe, expect, test } from 'bun:test'

import { frame } from '#dom-css-tests/drawing'
import { exported, type Exported } from '#dom-css-tests/export/exported'
import { cardFields, COLOR, designSystem } from '#dom-css-tests/tokens/design-system'

import type { SceneNode } from '@kalka/scene-graph'

const PRIMARY = 'var(--color-primary)'
const BLUE_500 = '#3B82F5'
const BLUE_300 = '#94C4FC'

/** A card drawn in the blue that its theme gives, or another one. */
const card = (name: string, drawn = COLOR.blue500, more: Partial<SceneNode> = {}) =>
  frame(name, { ...cardFields(drawn), ...more })
const inMode = (theme: string) => ({ variableModes: { theme } })

/** A card with others in it, each in a mode of its own. */
function nested(outer: ReturnType<typeof card>, ...inner: ReturnType<typeof card>[]) {
  return { ...outer, children: inner }
}

const colorOf = ({ inlineStyle }: Exported['element']) => inlineStyle?.['background-color']

describe('a layer bound to tokens', () => {
  test('is written with their variables', () => {
    const { element } = exported(card('Card'), {}, designSystem())
    expect(element.inlineStyle).toMatchObject({
      'background-color': PRIMARY,
      padding: 'var(--spacing-gutter)'
    })
    expect(element.attrs).not.toHaveProperty('data-theme')
  })

  test('is written with what it draws instead when asked to be, or when that is not theirs', () => {
    const literal = exported(card('Card'), { tokens: false }, designSystem()).element
    expect(literal.inlineStyle).toMatchObject({ 'background-color': BLUE_500, padding: '24px' })
    const stale = exported(card('Card', COLOR.blue300), {}, designSystem()).element
    expect(colorOf(stale)).toBe(BLUE_300)
    // A number without a unit is no length.
    const boundVariables = { 'fills/0/color': 'primary', paddingTop: 'count' }
    const unitless = exported(card('Card', undefined, { boundVariables }), {}, designSystem())
    expect(unitless.element.inlineStyle).toMatchObject({ padding: '24px' })
  })
})

describe('the mode of a layer', () => {
  const dark = card('Dark', COLOR.blue300, inMode('dark'))

  test('is an attribute on it, so that the token is there what the layer draws', () => {
    const { at } = exported(nested(card('Card'), dark), {}, designSystem())
    expect(at('Dark').attrs).toMatchObject({ 'data-theme': 'dark' })
    expect(colorOf(at('Dark'))).toBe(PRIMARY)
  })

  test('is in the attribute that its collection names', () => {
    const graph = designSystem()
    const theme = graph.variableCollections.get('theme')
    if (theme) theme.modeAttribute = 'data-scheme'
    const { attrs } = exported(nested(card('Card'), dark), {}, graph).at('Dark')
    expect(attrs).toMatchObject({ 'data-scheme': 'dark' })
    expect(attrs).not.toHaveProperty('data-theme')
  })

  // Dark is an attribute, light is the lack of one, and the contrast is up to the reader.
  test('leaves the values as drawn where it cannot be set', () => {
    const { at } = exported(
      nested(
        dark,
        card('Light', COLOR.blue500, inMode('light')),
        card('Contrast', COLOR.blue300, inMode('contrast'))
      ),
      {},
      designSystem()
    )
    expect(at('Dark').attrs).toMatchObject({ 'data-theme': 'dark' })
    expect(colorOf(at('Light'))).toBe(BLUE_500)
    expect(colorOf(at('Contrast'))).toBe(BLUE_300)
  })

  test('is by default the one that the editor shows', () => {
    const graph = designSystem()
    graph.setActiveMode('theme', 'dark')
    const { element } = exported(card('Card', COLOR.blue300), {}, graph)
    expect(element.attrs).toMatchObject({ 'data-theme': 'dark' })
    expect(colorOf(element)).toBe(PRIMARY)
  })
})
