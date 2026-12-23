import type { Page } from '@playwright/test'
import { fromUint8Array } from 'js-base64'

import { expect, test } from '#tests/e2e/fixtures'
import { CanvasHelper } from '#tests/helpers/canvas'
import { artboardDrawing } from '#tests/helpers/canvas/artboard-tiers'

interface Stack {
  back: string
  middle: string
  front: string
}

/** Three plain artboards that overlap, seen from far enough that a picture draws each. */
async function openStack(page: Page): Promise<Stack> {
  await page.addInitScript(() =>
    // oxlint-disable-next-line kalka/no-direct-storage-access -- Turns the surface on before the app loads.
    localStorage.setItem('kalka:one-surface', 'on')
  )
  await page.goto('/?test')
  await new CanvasHelper(page).waitForInit()
  const stack = await page.evaluate(() => {
    const store = window.kalka?.getStore?.()
    if (!store) throw new Error('Kalka store not initialized')
    const artboard = (at: number, r: number, g: number, b: number) =>
      store.graph.createNode('FRAME', store.state.currentPageId, {
        name: `Artboard ${at}`,
        x: at * 400,
        y: at * 400,
        width: 1000,
        height: 1000,
        fills: [{ type: 'SOLID', color: { r, g, b, a: 1 }, opacity: 1, visible: true }]
      }).id
    const ids = {
      back: artboard(0, 1, 0, 0),
      middle: artboard(1, 0, 0, 1),
      front: artboard(2, 0, 1, 0)
    }
    Object.assign(store.state, { zoom: 0.15, panX: 200, panY: 100 })
    store.requestRender()
    return ids
  })
  for (const id of Object.values(stack))
    await expect.poll(async () => (await artboardDrawing(page, id)).standIn).toBe('canvas')
  return stack
}

/** The color at a point of the page the artboards lie on, as the screen shows it. */
async function colorAt(page: Page, x: number, y: number): Promise<number[]> {
  const scene = page.getByTestId('dom-scene')
  const shot = fromUint8Array(await scene.screenshot())
  return scene.evaluate(
    async (element, { png, across, down }) => {
      const image = await createImageBitmap(
        await (await fetch(`data:image/png;base64,${png}`)).blob()
      )
      const context = new OffscreenCanvas(1, 1).getContext('2d')
      if (!context) throw new Error('No canvas to read the screenshot with')
      const scale = image.width / element.clientWidth
      context.drawImage(image, -Math.round(across * scale), -Math.round(down * scale))
      return [...context.getImageData(0, 0, 1, 1).data.subarray(0, 3)]
    },
    { png: shot, across: 200 + x * 0.15, down: 100 + y * 0.15 }
  )
}

const RED = [255, 0, 0]
const BLUE = [0, 0, 255]
const GREEN = [0, 255, 0]

async function expectStacked(page: Page): Promise<void> {
  await expect.poll(() => colorAt(page, 200, 200)).toEqual(RED)
  expect(await colorAt(page, 700, 700)).toEqual(BLUE)
  expect(await colorAt(page, 1200, 1200)).toEqual(GREEN)
}

/** Selects layers and nothing else, and has the canvas draw a frame. */
async function selectOnly(page: Page, ids: string[]): Promise<void> {
  await page.evaluate((selected) => {
    const store = window.kalka?.getStore?.()
    store?.select(selected)
    store?.requestRender()
  }, ids)
}

test('artboards drawn on one surface stay in order around a live one', async ({ page }) => {
  const { back, middle, front } = await openStack(page)
  for (const id of [back, middle, front])
    expect((await artboardDrawing(page, id)).rendered).toBe(false)
  await expectStacked(page)

  // Working in the middle one wakes it: what lies over it goes back above it.
  await selectOnly(page, [middle])
  await expect.poll(async () => (await artboardDrawing(page, middle)).painted).toBe(true)
  await expect.poll(async () => (await artboardDrawing(page, front)).rendered).toBe(true)
  expect((await artboardDrawing(page, back)).rendered).toBe(false)
  await selectOnly(page, [])
  await expect.poll(async () => (await artboardDrawing(page, front)).rendered).toBe(false)
  await expectStacked(page)
})

test('artboards go back to their own elements when the graphics card lets the surface go', async ({
  page
}) => {
  const { back } = await openStack(page)
  const lose = (lost: boolean) =>
    page.evaluate((isLost) => {
      CanvasRenderingContext2D.prototype.isContextLost = () => isLost
      document
        .querySelector('[data-kalka-surface]')
        ?.dispatchEvent(new Event(isLost ? 'contextlost' : 'contextrestored'))
    }, lost)
  await lose(true)
  await expect.poll(async () => (await artboardDrawing(page, back)).rendered).toBe(true)
  await expectStacked(page)
  await lose(false)
  await expect.poll(async () => (await artboardDrawing(page, back)).rendered).toBe(false)
  await expectStacked(page)
})
