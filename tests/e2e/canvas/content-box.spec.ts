import { expect, test } from '@playwright/test'

import { expectDefined } from '#tests/helpers/assert'
import { CanvasHelper } from '#tests/helpers/canvas'
import { getNodeById } from '#tests/helpers/store'

test('a padded frame written as content-box keeps its size while the canvas draws again', async ({
  page
}) => {
  await page.goto('/')
  const canvas = new CanvasHelper(page)
  await canvas.waitForInit()
  const id = await page.evaluate(() => {
    const store = window.kalka?.getStore?.()
    if (!store) throw new Error('Kalka store is not initialized')
    const { graph, state } = store
    const frame = graph.createNode('FRAME', state.currentPageId, {
      width: 700,
      height: 140,
      layoutMode: 'VERTICAL',
      paddingTop: 50,
      paddingRight: 50,
      paddingBottom: 50,
      paddingLeft: 50,
      style: { 'box-sizing': 'content-box', width: '600px' }
    })
    graph.createNode('FRAME', frame.id, { width: 600, height: 40 })
    return frame.id
  })

  for (const itemSpacing of [1, 2, 3, 4]) {
    await page.evaluate(
      ([frame, gap]) =>
        window.kalka?.getStore?.().updateNodeWithUndo(frame, { itemSpacing: gap }, 'Gap'),
      [id, itemSpacing] as const
    )
    await canvas.waitForRender()
  }

  const { width, height } = expectDefined(await getNodeById(page, id), 'the padded frame')
  expect(width).toBe(700)
  expect(height).toBe(140)
  canvas.assertNoErrors()
})
