import { expect, test } from '@playwright/test'

import { pixelGridDriver } from '#tests/helpers/canvas/pixel-grid-driver'
import { useEditor } from '#tests/helpers/editor/session'

// As in Figma desktop 126: the grid shows once a pixel of the document covers 8 of the screen's,
// so at 800 %, or 400 % on a 2x screen.

const editor = useEditor('/?test&no-chrome&no-rulers')
const grid = pixelGridDriver(() => editor.page)

/** The corner of the canvas, once it has drawn what came before. */
async function corner() {
  await editor.canvas.waitForRender()
  return editor.canvas.screenshotCanvasRegion(480, 320)
}

test("Shift+' hides the pixel grid of a canvas seen close, and shows it again", async () => {
  await grid.showAtZoom(8)
  const lined = await corner()
  expect(lined).toMatchSnapshot('pixel-grid-800.png', { maxDiffPixelRatio: 0, threshold: 0 })
  await editor.press('Shift+Quote')
  expect(lined.equals(await corner())).toBe(false)
  await editor.press('Shift+Quote')
  expect(lined.equals(await corner())).toBe(true)
})

test('a canvas seen from a little further has no pixel grid to hide', async () => {
  await grid.showAtZoom(8 / (await grid.devicePixelRatio()) - 0.1)
  const plain = await corner()
  await editor.press('Shift+Quote')
  expect(plain.equals(await corner())).toBe(true)
  await editor.press('Shift+Quote')
})

test("Shift+Mod+' stops layers from landing on whole pixels, then lets them again", async () => {
  await grid.showAtZoom(1)
  expect(await grid.snapsToPixelGrid()).toBe(true)
  for (const snaps of [false, true]) {
    await editor.press('Mod+Shift+Quote')
    await expect.poll(grid.snapsToPixelGrid).toBe(snaps)
  }
})
