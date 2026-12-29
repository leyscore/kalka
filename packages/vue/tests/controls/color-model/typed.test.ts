import { describe, expect, test } from 'bun:test'

import { parseColor } from '@kalka/scene-graph/color'
import type { Color } from '@kalka/scene-graph/primitives'
import { useColorModel } from '@kalka/vue'

const PLUM: Color = { r: 0.6, g: 0.2, b: 0.4, a: 0.35 }
const RED: Color = { r: 1, g: 0, b: 0, a: 1 }

/** Types in the hex field of a color, and gives back what it answers and reports. */
function type(text: string, color = PLUM) {
  const reported: Color[] = []
  const { updateHex } = useColorModel({ color, onUpdate: (next) => reported.push(next) })
  return { answer: updateHex(text), reported }
}

describe('a color typed in a hex field', () => {
  test.each([
    ['white', [255, 255, 255]],
    ['RED', [255, 0, 0]],
    [' Magenta ', [255, 0, 255]],
    ['lightgoldenrodyellow', [250, 250, 210]]
  ])('can be the name %p', (text, [r, g, b]) => {
    const named = { r: r / 255, g: g / 255, b: b / 255, a: PLUM.a }
    expect(type(text)).toEqual({ answer: named, reported: [named] })
  })

  test.each(['FFCC00', '#ffcc00', 'FC0', ' #fc0 ', 'rgb(255 204 0)', 'rgb(255 204 0 / 80%)'])(
    'can be %p, and keeps its own alpha',
    (text) => {
      const yellow = { r: 1, g: 0.8, b: 0, a: PLUM.a }
      expect(type(text)).toEqual({ answer: yellow, reported: [yellow] })
    }
  )

  test('is brought within what a document can show', () => {
    const [{ r, g, b, a }] = type('color(display-p3 1 none 0)').reported
    for (const channel of [r, g, b]) {
      expect(channel).toBeGreaterThanOrEqual(0)
      expect(channel).toBeLessThanOrEqual(1)
    }
    expect(a).toBe(PLUM.a)
  })

  test.each(['whitee', '#white', '12', '', '  ', 'blur(3px)', 'transparent', '#ff000000'])(
    'changes nothing when it is %p',
    (text) => {
      expect(type(text, RED)).toEqual({ answer: RED, reported: [] })
    }
  )

  test('changes nothing when it names the color already there', () => {
    expect(type('red', RED)).toEqual({ answer: RED, reported: [] })
  })
})

test('other readers of colors still get black for what is no color', () => {
  expect(parseColor('whitee')).toEqual({ r: 0, g: 0, b: 0, a: 1 })
})
