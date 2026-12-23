import { expect, test } from 'bun:test'

import { mediaApplies } from '#dom-css/runtime/media-query'

test('conditions on the width of the window', () => {
  const applied = (condition: string) => [390, 600, 1440].filter((w) => mediaApplies(condition, w))
  expect(applied('(max-width: 600px)')).toEqual([390, 600])
  expect(applied('screen and (min-width: 40em)')).toEqual([1440])
  expect(applied('(width < 600px)')).toEqual([390])
  expect(applied('(500px <= width < 90rem)')).toEqual([600])
  expect(applied('(min-width:500px) and (max-width:700px), (min-width:1400px)')).toEqual([
    600, 1440
  ])
  expect(applied('not screen and (max-width: 600px)')).toEqual([1440])
})

test('a design is on a light screen, with a mouse', () => {
  for (const condition of ['print', '(prefers-color-scheme: dark)', '(hover: none)'])
    expect(mediaApplies(condition, 1440)).toBe(false)
  for (const condition of ['all', '(hover: hover)', '(orientation: landscape)'])
    expect(mediaApplies(condition, 1440)).toBe(true)
})
