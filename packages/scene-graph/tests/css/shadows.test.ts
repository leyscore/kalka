import { expect, test } from 'bun:test'

import type { Effect } from '@kalka/scene-graph'
import { parseCSSShadows } from '@kalka/scene-graph/css'

import { RED } from '../helpers/tokens'

const BLACK = { r: 0, g: 0, b: 0, a: 1 }

/** A black shadow as Kalka keeps it: 4 pixels down, with a blur of 8, unless told otherwise. */
const shadow = (fields: Partial<Effect> = {}): Effect => ({
  type: 'DROP_SHADOW',
  visible: true,
  color: BLACK,
  offset: { x: 0, y: 4 },
  radius: 8,
  spread: 0,
  ...fields
})

test.each<[string, Effect]>([
  ['0 4px 8px', shadow()],
  ['0 4px 8px red', shadow({ color: RED })],
  ['red 0 4px 8px', shadow({ color: RED })],
  ['0 4px 8px rgb(255 0 0)', shadow({ color: RED })],
  ['0 0.25rem 8px 2px rgba(0, 0, 0, 0.5)', shadow({ spread: 2, color: { ...BLACK, a: 0.5 } })],
  ['inset 0 1px #000', shadow({ type: 'INNER_SHADOW', offset: { x: 0, y: 1 }, radius: 0 })]
])('%p is a shadow, also after another', (value, expected) => {
  expect(parseCSSShadows(value)).toEqual([expected])
  expect(parseCSSShadows(`0 4px 8px red, ${value}`)).toEqual([shadow({ color: RED }), expected])
})

test('what has no lengths, no visible color or two colors is no shadow', () => {
  const values = ['none', '', '0', 'red', '0 4px 8px transparent', '0 4px 8px red blue']
  expect(values.flatMap((value) => parseCSSShadows(value))).toEqual([])
})
