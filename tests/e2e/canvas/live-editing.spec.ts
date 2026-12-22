import { expect, test, type Page } from '@playwright/test'
import { fromUint8Array } from 'js-base64'

import { OpenDocuments } from '#tests/helpers/editor/documents'
import { pointAt } from '#tests/helpers/editor/gesture'
import { box } from '#tests/helpers/editor/layout'
import { solidPaint } from '#tests/helpers/editor/paint'
import {
  boxOf,
  openEditor,
  type EditorSession,
  type LayerPlan
} from '#tests/helpers/editor/session'
import { editorStore } from '#tests/helpers/editor/store'

// Large and at 2x, where a layer drawn between two pixels shows.
test.use({ viewport: { width: 1700, height: 1100 }, deviceScaleFactor: 2 })

const INK = [solidPaint(0, 0, 0)]

async function placeCard(editor: EditorSession, holds: LayerPlan[] = []) {
  const { Card } = await editor.arrange([
    { ...box('Card', 320, 120, 100, 100), type: 'FRAME', fills: [solidPaint(1, 1, 1)], holds }
  ])
  await editor.select(Card)
  return Card
}

test('a design is as sharp while it is dragged as it is at rest', async ({ page }) => {
  const editor = await openEditor(page)
  // Hairlines a quarter of a pixel further each time, and small text.
  const hairlines = [20, 40.25, 60.5, 80.75].map((x) => ({
    ...box(`Line at ${x}`, 1, 80, x, 20),
    fills: INK
  }))
  await placeCard(editor, [
    ...hairlines,
    {
      ...box('Words', 190, 60, 110, 25),
      type: 'TEXT',
      text: 'Crisp at rest\nAnd while editing',
      fontFamily: 'Inter',
      fontSize: 16,
      fontWeight: 400,
      fills: INK
    }
  ])
  const corner = await editor.spot(112, 112)
  const picture = () => page.screenshot({ clip: { ...corner, width: 296, height: 96 } })
  const atRest = await picture()
  expect(atRest).toMatchSnapshot('retained-hidpi-crisp.png')

  // Held where it was: moved, and brought back without letting go.
  const grip = { x: 390, y: 200 }
  await pointAt(editor, grip)
  await page.mouse.down()
  await pointAt(editor, { ...grip, x: grip.x + 20 }, 2)
  await pointAt(editor, grip, 2)
  await editor.canvas.waitForRender()
  const held = await picture()
  await page.mouse.up()
  expect(held.equals(atRest)).toBe(true)
})

/** The red, green and blue the screen shows at a point of the window. */
async function shownAt(page: Page, x: number, y: number): Promise<number[]> {
  const picture = await page.screenshot({ clip: { x, y, width: 1, height: 1 }, scale: 'css' })
  return page.evaluate(
    async (source) => {
      const image = new Image()
      image.src = source
      await image.decode()
      const ink = new OffscreenCanvas(1, 1).getContext('2d')
      if (!ink) throw new Error('No 2D canvas')
      ink.drawImage(image, 0, 0)
      return Array.from(ink.getImageData(0, 0, 1, 1).data.subarray(0, 3))
    },
    `data:image/png;base64,${fromUint8Array(picture)}`
  )
}

for (const fixture of [null, 'gold-preview.fig']) {
  test(`the canvas follows a color while it is chosen, in ${fixture ?? 'a blank document'}`, async ({
    page
  }) => {
    const editor = await openEditor(page)
    if (fixture) {
      test.slow()
      await new OpenDocuments(page).openFixture(fixture)
      await editor.waitForStillView()
      await editor.lookAt({ zoom: 1, panX: 0, panY: 0 })
    }
    const card = await placeCard(editor)
    const store = await editorStore(page)
    // sRGB gives the same numbers on every machine. The canvas takes it up when it is resized.
    await store.evaluate((open) => open.setDocumentColorSpace('srgb'))
    await page.setViewportSize({ width: 1700, height: 1101 })

    await page.getByRole('button', { name: 'Fill', exact: true }).click()
    const shades = await boxOf(
      page.getByRole('slider', { name: 'Saturation, Brightness', exact: true }).locator('..')
    )
    const choose = (across: number, down: number) =>
      page.mouse.move(shades.x + shades.width * across, shades.y + shades.height * down)
    const inside = await editor.spot(180, 160)

    const shown: number[][] = []
    await choose(0.25, 0.3)
    await page.mouse.down()
    for (const across of [0.4, 0.6, 0.8]) {
      await choose(across, 0.4)
      await editor.canvas.waitForRender()
      const pixel = await shownAt(page, inside.x, inside.y)
      const { r, g, b } = (await editor.layer(card)).fills[0].color
      const chosen = [r, g, b].map((channel) => Math.round(channel * 255))
      const gaps = pixel.map((channel, index) => Math.abs(channel - chosen[index]))
      expect(Math.max(...gaps), `${pixel.join(', ')} for ${chosen.join(', ')}`).toBeLessThanOrEqual(
        1
      )
      // One edit so far: it is undone as a whole.
      expect(await store.evaluate(({ undo }) => undo.isBatching)).toBe(true)
      shown.push(pixel)
    }
    await page.mouse.up()
    expect(new Set(shown.map(String)).size).toBe(3)
    editor.expectNoCrash()
  })
}
