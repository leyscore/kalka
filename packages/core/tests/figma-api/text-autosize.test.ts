import { beforeAll, describe, expect, test } from 'bun:test'

import { expectDefined } from '#core-tests/helpers/assert'

import { fontManager } from '#core/text/fonts'

import { Script } from './helpers/script'

// Values read in Figma on 7 October 2026, with Inter Regular. Expect a pixel of difference, from
// the rounding of line heights.

beforeAll(async () => {
  const inter = await fontManager.fetchBundledFont('/Inter-Regular.ttf')
  fontManager.markLoaded('Inter', 'Regular', expectDefined(inter, 'bundled Inter font'))
})

/** A text layer, with its size and whether it fits its content. */
function text() {
  const layer = new Script().draw('TEXT')
  const size = () => [layer.width, layer.height]
  const mode = () => Reflect.get(layer, 'textAutoResize')
  return { layer, size, mode }
}

describe('the size of text from a script', () => {
  // Figma gives empty text the height of a line; the browser lays an empty block out at none.
  test.failing('is one line high and has no width when new', () => {
    const { layer, size, mode } = text()
    expect([mode(), layer.fontSize]).toEqual(['WIDTH_AND_HEIGHT', 12])
    expect(size()).toEqual([0, 15])
  })

  test.each([
    ['Hello', 12, [29, 15]],
    ['Hello world, a longer line of text', 12, [180, 15]],
    ['Hello', 24, [58, 29]]
  ])('fits %j at %d px', (characters, fontSize, [width, height]) => {
    const { layer } = text()
    layer.characters = 'What it said before'
    layer.characters = characters
    layer.fontSize = fontSize
    // The browser keeps fractions of a pixel that Figma rounds.
    expect(layer.width).toBeCloseTo(width, 0)
    expect(layer.height).toBeCloseTo(height, 0)
  })

  test('is fixed by a resize, whatever it said', () => {
    const { layer, size, mode } = text()
    layer.characters = 'Hello'
    layer.resize(200, 50)
    expect([mode(), ...size()]).toEqual(['NONE', 200, 50])

    Reflect.set(layer, 'textAutoResize', 'HEIGHT')
    layer.resize(100, 10)
    layer.characters = 'Hello there, this wraps across lines'
    expect([mode(), ...size()]).toEqual(['NONE', 100, 10])
  })
})
