import { describe, expect, test } from 'bun:test'

import { guid } from '#fig-tests/helpers/guid'
import { invalidateInheritedTextData } from '#fig/instance-overrides/text-provenance'

import type { NodeChange } from '@kalka/kiwi/fig/codec'

// A file has where the letters of a text go. In an instance that changes the text, that holds only
// if the change leaves the letters where they were.
const LAID_OUT = { layoutSize: { x: 40, y: 20 } }
const ARIAL = { fontName: { family: 'Arial', style: 'Regular' } }
const label = (): NodeChange => ({
  textData: { characters: 'Save' },
  fontSize: 14,
  derivedTextData: { ...LAID_OUT }
})

describe('the layout of a text', () => {
  test.each<[string, NodeChange]>([
    ['another size', { fontSize: 20 }],
    ['another font', ARIAL],
    ['a text style', { styleIdForText: { guid: guid(2) } }],
    ['a style on some letters', { textData: { characters: 'Save', characterStyleIDs: [1] } }]
  ])('is forgotten with %s', (_change, change) => {
    const text = label()
    invalidateInheritedTextData(text, change)
    expect(text.derivedTextData).toBeUndefined()
  })

  test.each<[string, NodeChange]>([
    ['the size it had', { fontSize: 14 }],
    ['another colour', { fillPaints: [] }],
    [
      'a text that brings its own layout',
      { textData: { characters: 'Send' }, derivedTextData: { layoutSize: { x: 80, y: 20 } } }
    ]
  ])('is kept with %s', (_change, change) => {
    const text = label()
    invalidateInheritedTextData(text, change)
    expect(text.derivedTextData).toEqual(LAID_OUT)
  })

  test('is forgotten where older files have it, with the text', () => {
    const line = { firstCharacter: 0, endCharacter: 4, position: { x: 0, y: 13 } }
    const metrics = { width: 39, lineHeight: 18, lineAscent: 11 }
    const textData = { characters: 'Save', ...LAID_OUT, baselines: [{ ...line, ...metrics }] }
    const text: NodeChange = { fontSize: 14, textData }
    invalidateInheritedTextData(text, ARIAL)
    expect(text.textData).toEqual({ characters: 'Save' })
  })
})
