import { expect, test } from 'bun:test'

import { attributesOf } from '../helpers/jsx'

const shadowsOf = (shadow: string) => attributesOf('FRAME', `shadow="${shadow}"`).fields.effects
const BLUE = { r: 0, g: 0, b: 1, a: 1 }

test.each(['1 6 12 #0000ff', '1px 6px 12px #0000ff', 'rgb(0 0 255) 1px 6px 12px'])(
  'a shadow is written as in CSS: %s',
  (shadow) => {
    expect(shadowsOf(shadow)).toEqual([
      {
        type: 'DROP_SHADOW',
        visible: true,
        color: BLUE,
        offset: { x: 1, y: 6 },
        radius: 12,
        spread: 0
      }
    ])
  }
)

test('a layer can have several shadows, some of them inside or spread', () => {
  expect(shadowsOf('0 6 12 3 #0000ff, inset 0 2 0 #000')).toMatchObject([
    { type: 'DROP_SHADOW', color: BLUE, radius: 12, spread: 3 },
    { type: 'INNER_SHADOW', offset: { x: 0, y: 2 }, radius: 0 }
  ])
})
