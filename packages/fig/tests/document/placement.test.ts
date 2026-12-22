import { describe, expect, test } from 'bun:test'

import { layer, matrix, openLayers } from '#fig-tests/helpers/records'

import type { NodeChange } from '@kalka/kiwi/fig/codec'

const open = (type: 'VECTOR' | 'TEXT', fields: NodeChange) => {
  const only = layer(type, fields)
  const { graph, at } = openLayers([only])
  return { graph, node: at(only) }
}

describe('where a layer is', () => {
  test('a mirrored one starts at its left edge, not where Figma draws from', () => {
    const { node } = open('VECTOR', {
      size: { x: 17, y: 36 },
      transform: matrix(70, 7, [-1, 0, 0, 1])
    })

    expect(node).toMatchObject({ x: 53, y: 7, flipX: true })
  })

  test('a turned one is placed by its middle', () => {
    const { node } = open('VECTOR', {
      size: { x: 100, y: 20 },
      transform: matrix(10, 20, [0, -1, 1, 0])
    })

    expect(node.x).toBeCloseTo(-50)
    expect(node.y).toBeCloseTo(60)
    expect(node.rotation).toBeCloseTo(90)
  })
})

describe('text', () => {
  const pixels = (value: number) => ({ value, units: 'PIXELS' as const })

  /** What Figma saved of a text of one line: the layout's height, and the font's own. */
  const oneLine = (height: number, ofFont: number) => ({
    layoutSize: { x: 200, y: height },
    baselines: [
      {
        firstCharacter: 0,
        endCharacter: 7,
        position: { x: 0, y: 12 },
        width: 190,
        lineY: 0,
        lineHeight: ofFont,
        lineAscent: 13
      }
    ]
  })

  test.each([
    ['the one the file sets when the layout is as tall', 44, 48.65, 44],
    ["the font's when the layout is not", 14, 16.94, 16.94]
  ])('its line height is %s', (_, height, ofFont, expected) => {
    const { node } = open('TEXT', {
      textData: { characters: 'Reviews' },
      fontSize: 40,
      lineHeight: pixels(expected === 44 ? 44 : 36),
      derivedTextData: oneLine(height, ofFont)
    })

    expect(node.lineHeight).toBe(expected)
  })

  test('its saved outlines go when its words change, not when anything else does', () => {
    const outline = new Uint8Array([0])
    const glyph = {
      commandsBlob: 0,
      position: { x: 2, y: 8 },
      fontSize: 14,
      firstCharacter: 0,
      advance: 1
    }
    const text = layer('TEXT', {
      textData: { characters: 'A' },
      derivedTextData: { layoutSize: { x: 10, y: 10 }, glyphs: [{ ...glyph, rotation: 0 }] }
    })
    const { graph, at } = openLayers([text], { blobs: [outline] })

    graph.updateNode(at(text).id, { opacity: 0.5 })
    expect(at(text).derivedTextGlyphs).toEqual([
      {
        commandsBlob: outline,
        x: 2,
        y: 8,
        fontSize: 14,
        firstCharacter: 0,
        rotation: 0,
        advance: 14
      }
    ])

    graph.updateNode(at(text).id, { text: 'B' })
    expect(at(text).derivedTextGlyphs).toBeNull()
  })

  // Figma writes a layout as large as the text's words even for a box someone fixed.
  test.each([
    ['fixed, as large as its words', 'NONE', { x: 56, y: 22 }, true],
    ['fixed, larger than its words', 'NONE', { x: 120, y: 48 }, true],
    ['fixed, outside auto layout', 'NONE', { x: 56, y: 22 }, false],
    ['as large as its words', 'WIDTH_AND_HEIGHT', { x: 56, y: 22 }, true]
  ] as const)('a box %s stays so', (_, textAutoResize, size, isInStack) => {
    const text = layer('TEXT', {
      name: 'Label',
      size,
      textAutoResize,
      textUserLayoutVersion: 4,
      textExplicitLayoutVersion: 1,
      textData: { characters: 'Buy now' },
      lineHeight: pixels(22),
      derivedTextData: { ...oneLine(22, 22), layoutSize: { x: 56, y: 22 } }
    })
    const stack = layer(
      'FRAME',
      { stackMode: 'HORIZONTAL', stackCounterSizing: 'RESIZE_TO_FIT_WITH_IMPLICIT_SIZE' },
      [text]
    )
    const { at } = openLayers([isInStack ? stack : text])

    expect(at(text)).toMatchObject({ textAutoResize, width: size.x, height: size.y })
  })
})
