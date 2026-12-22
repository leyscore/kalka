import { expect, test } from 'bun:test'

import { Script } from './helpers/script'

const WRITTEN = { width: '50%', 'border-radius': '1rem', cursor: 'pointer' }

/** A column whose CSS says more than its fields. */
function card() {
  const figma = new Script()
  const layer = figma.draw('FRAME', { size: [200, 100], layoutMode: 'VERTICAL', itemSpacing: 8 })
  const node = figma.stored(layer)
  figma.graph.updateNode(layer.id, { style: WRITTEN })
  return { layer, written: () => node.style }
}

test('getCSSAsync gives the CSS that a layer is drawn with', async () => {
  const drawn = { display: 'flex', 'flex-direction': 'column', gap: '8px' }
  expect(await card().layer.getCSSAsync()).toMatchObject({ ...drawn, ...WRITTEN })
})

test('setting a field takes back the CSS written for it, and only that', async () => {
  const { layer, written } = card()
  layer.opacity = 0.5
  expect(written()).toEqual(WRITTEN)
  layer.cornerRadius = 6
  expect(written()).toEqual({ width: WRITTEN.width, cursor: WRITTEN.cursor })
  layer.resize(320, 100)
  expect(written()).toEqual({ cursor: WRITTEN.cursor })
  const drawn = { width: '320px', 'border-radius': '6px', opacity: '0.5', cursor: 'pointer' }
  expect(await layer.getCSSAsync()).toMatchObject(drawn)
})
