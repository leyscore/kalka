import { expect, test } from '@playwright/test'

import { box } from '#tests/helpers/editor/layout'
import { solidPaint } from '#tests/helpers/editor/paint'
import { useEditor } from '#tests/helpers/editor/session'

const editor = useEditor('/?test&no-chrome&no-rulers')

test('scene canvas repaints selected node during drag', async () => {
  const { Tile } = await editor.arrange([
    { ...box('Tile', 80, 80, 120, 120), fills: [solidPaint(0.1, 0.45, 1)] }
  ])
  await editor.select(Tile)
  const scene = editor.page.getByTestId('dom-scene')
  const atRest = await scene.screenshot()

  const { x, y } = await editor.spot(160, 160)
  await editor.page.mouse.move(x, y)
  await editor.page.mouse.down()
  await editor.page.mouse.move(x + 100, y, { steps: 12 })
  await editor.canvas.waitForRender()
  const onTheWay = await scene.screenshot()
  await editor.page.mouse.up()

  expect(onTheWay.equals(atRest)).toBe(false)
})
