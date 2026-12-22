import { expect, test } from 'bun:test'

import { draw, recordsIn } from '#core-tests/helpers/fig/file'

test('text in auto layout is saved with the way each layer sizes itself', async () => {
  const sizings = ['NONE', 'HEIGHT', 'WIDTH_AND_HEIGHT'] as const
  const file = await draw((graph, page) => {
    const row = graph.createNode('FRAME', page.id, { layoutMode: 'HORIZONTAL' })
    for (const sizing of sizings)
      graph.createNode('TEXT', row.id, { name: sizing, text: 'Buy', textAutoResize: sizing })
  })
  const texts = [...recordsIn(file).values()].filter(({ type }) => type === 'TEXT')
  expect(texts.map(({ name, textAutoResize }) => [name, textAutoResize])).toEqual(
    sizings.map((sizing) => [sizing, sizing])
  )
})
