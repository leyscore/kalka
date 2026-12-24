import { expect, test } from 'bun:test'

import type { GridTrack } from '@kalka/scene-graph'

import { attributesOf } from './helpers/jsx'

const share = (value = 1): GridTrack => ({ sizing: 'FR', value })
const pixels = (value: number): GridTrack => ({ sizing: 'FIXED', value })
const content: GridTrack = { sizing: 'AUTO', value: 0 }

test.each<[columns: string, ...tracks: GridTrack[]]>([
  ['240px 1fr 240px', pixels(240), share(), pixels(240)],
  ['3fr 48', share(3), pixels(48)],
  ['repeat(4, 1fr)', share(), share(), share(), share()],
  ['repeat(2, 1fr 16px)', share(), pixels(16), share(), pixels(16)],
  ['auto minmax(0, 1fr)', content, share()],
  // Nothing in a grid is as wide as ten letters: such a column fits its content.
  ['1fr 10em', share(), content]
])('a grid reads the columns %p', (columns, ...tracks) => {
  const { fields } = attributesOf('FRAME', `grid columns="${columns}"`)
  expect(fields.gridTemplateColumns).toEqual(tracks)
})
