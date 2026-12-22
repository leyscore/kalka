import { expect, test } from 'bun:test'

import { computeAllLayouts } from '@kalka/core/layout'
import { parsePenFile, type PenNode } from '@kalka/pen'

/** Reads nodes from a `.pen` file, lays them out, and gives a layer's box by its ID. */
function laidOut(...children: PenNode[]) {
  const graph = parsePenFile(JSON.stringify({ version: '2.17', children }))
  computeAllLayouts(graph)
  return (id: string) => {
    const { x, y, width, height } = graph.getNode(id) ?? {}
    return { x, y, width, height }
  }
}

const PHOTO: PenNode = { id: 'photo', type: 'frame', width: 620, height: 420 }

test('a frame that names no layout sets its children in a row, and one fills what is left', () => {
  const box = laidOut({
    id: 'screen',
    type: 'frame',
    width: 1440,
    layout: 'vertical',
    children: [
      {
        id: 'section',
        type: 'frame',
        width: 'fill_container',
        gap: 56,
        padding: [72, 80],
        alignItems: 'center',
        children: [PHOTO, { id: 'words', type: 'frame', width: 'fill_container', height: 420 }]
      }
    ]
  })

  expect(box('section')).toMatchObject({ width: 1440, height: 564 })
  expect(box('photo')).toEqual({ x: 80, y: 72, width: 620, height: 420 })
  expect(box('words')).toEqual({ x: 756, y: 72, width: 604, height: 420 })
})

test.each(['fit_content', 'fit_content(100)'])('%s is as high as the content', (height) => {
  const box = laidOut({
    id: 'section',
    type: 'frame',
    width: 1440,
    height,
    padding: 10,
    children: [PHOTO]
  })

  expect(box('section').height).toBe(440)
})

test('fit_content(N) is N high and wide without content', () => {
  const box = laidOut({
    id: 'empty',
    type: 'frame',
    width: 'fit_content(240)',
    height: 'fit_content(120)'
  })

  expect(box('empty')).toMatchObject({ width: 240, height: 120 })
})

test('a button is about as wide as its label, not as a placeholder', () => {
  const label: PenNode = { id: 'label', type: 'text', content: 'Button', fontSize: 18 }
  const box = laidOut({ id: 'button', type: 'frame', padding: [12, 24], children: [label] })

  expect(box('label').width).toBeGreaterThan(0)
  expect(box('label').width).toBeLessThan(200)
  expect(box('button').width).toBe((box('label').width ?? 0) + 48)
})
