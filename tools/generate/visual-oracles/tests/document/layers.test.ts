import { expect, test } from 'bun:test'

import { movedLayers, type Layer } from '#visual/document/layers'

const layer = (id: string, parent: string | null, x: number, width = 10): Layer => ({
  id,
  parent,
  name: id,
  type: 'FRAME',
  x,
  y: 0,
  width,
  height: 10
})

test('blames the layer that moved, not the ones inside it', () => {
  const stored = [layer('root', null, 0), layer('card', 'root', 5), layer('text', 'card', 8)]
  const laidOut = [layer('root', null, 0), layer('card', 'root', 25), layer('text', 'card', 28)]
  expect(movedLayers(stored, laidOut)).toEqual([
    {
      id: 'card',
      name: 'card',
      type: 'FRAME',
      offset: 20,
      size: 0,
      stored: '5,0 10×10',
      laidOut: '25,0 10×10'
    }
  ])
})

test('puts the largest change first, and skips changes under a pixel and new layers', () => {
  const stored = [layer('a', null, 0), layer('b', null, 0), layer('c', null, 0)]
  const laidOut = [
    layer('a', null, 2),
    layer('b', null, 0, 40),
    layer('c', null, 0.5),
    layer('new', null, 90)
  ]
  expect(movedLayers(stored, laidOut).map(({ id }) => id)).toEqual(['b', 'a'])
})
