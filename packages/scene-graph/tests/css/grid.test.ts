import { describe, expect, test } from 'bun:test'

import { parseCSSGridTracks } from '@kalka/scene-graph/css'

/** The tracks of a grid in short: `2fr`, `64` for one of 64 pixels, or `auto`. */
const tracks = (value: string) =>
  parseCSSGridTracks(value)
    .map((track) => {
      if (track.sizing === 'AUTO') return track.value === 0 ? 'auto' : `auto of ${track.value}`
      return track.sizing === 'FR' ? `${track.value}fr` : `${track.value}`
    })
    .join(' ')

describe('the tracks of a CSS grid', () => {
  test.each([
    ['1fr 200px 1fr', '1fr 200 1fr'],
    ['2fr 64', '2fr 64'],
    ['10rem 1fr', '160 1fr'],
    ['minmax(0, 1fr) auto', '1fr auto'],
    ['repeat(3, 1fr)', '1fr 1fr 1fr'],
    ['repeat(2, 40px 1fr)', '40 1fr 40 1fr'],
    ['repeat(2, minmax(0, 1fr) 100px)', '1fr 100 1fr 100'],
    ['  REPEAT( 2 ,  1fr )   120px  ', '1fr 1fr 120']
  ])('of %p are %p', (value, expected) => {
    expect(tracks(value)).toBe(expected)
  })

  // A width of zero would hide what is in the track.
  test.each([
    ['its font', '10em 1fr', 'auto 1fr'],
    ['its content', 'fit-content(200px) 1fr', 'auto 1fr'],
    ['the room there is', 'repeat(auto-fill, 100px)', 'auto']
  ])('fit what they hold if their size depends on %s', (_, value, expected) => {
    expect(tracks(value)).toBe(expected)
  })

  test('are at most a hundred, and each is an object of its own', () => {
    const many = parseCSSGridTracks('repeat(100000, 1fr)')
    expect(many).toHaveLength(100)
    expect(new Set(many).size).toBe(100)
  })
})
