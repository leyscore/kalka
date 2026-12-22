import { expect, test } from '@playwright/test'

import { expectDefined } from '#tests/helpers/assert'
import { CanvasHelper } from '#tests/helpers/canvas'
import { getNodeById } from '#tests/helpers/store'

test('a turned layer in auto layout stays put while the canvas draws again', async ({ page }) => {
  await page.goto('/')
  const canvas = new CanvasHelper(page)
  await canvas.waitForInit()
  const { frame, line } = await page.evaluate(() => {
    const store = window.kalka?.getStore?.()
    if (!store) throw new Error('Kalka store is not initialized')
    const { graph, state } = store
    const made = graph.createNode('FRAME', state.currentPageId, {
      width: 300,
      height: 300,
      layoutMode: 'HORIZONTAL'
    })
    const turned = graph.createNode('LINE', made.id, {
      layoutPositioning: 'ABSOLUTE',
      x: 52.5,
      y: 149.73432,
      width: 104,
      height: 0,
      rotation: -120
    })
    return { frame: made.id, line: turned.id }
  })

  for (let step = 0; step < 6; step++) {
    await page.evaluate(
      ({ id, itemSpacing }) =>
        window.kalka?.getStore?.().updateNodeWithUndo(id, { itemSpacing }, 'Gap'),
      { id: frame, itemSpacing: step + 1 }
    )
    await canvas.waitForRender()
  }

  const { x, y } = expectDefined(await getNodeById(page, line), 'the turned line')
  expect(x).toBeCloseTo(52.5, 1)
  expect(y).toBeCloseTo(149.73, 1)
  canvas.assertNoErrors()
})
