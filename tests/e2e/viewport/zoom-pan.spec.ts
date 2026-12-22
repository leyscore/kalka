import { expect, test } from '@playwright/test'

import { solidPaint } from '#tests/helpers/editor/paint'
import { useEditor, type LayerPlan } from '#tests/helpers/editor/session'

const editor = useEditor('/?test&no-chrome&no-rulers')

const GREY_BLUE = solidPaint(0.5, 0.5, 0.8)

/** 200 squares in rows of 15, enough for a gesture to move real content. */
const FIELD: LayerPlan[] = Array.from({ length: 200 }, (_, index) => ({
  type: 'RECTANGLE',
  name: `Square ${index}`,
  x: (index % 15) * 60,
  y: Math.floor(index / 15) * 60,
  width: 50,
  height: 50,
  fills: [GREY_BLUE]
}))

let squares: Record<string, string>

test.beforeEach(async () => {
  squares = await editor.arrange(FIELD)
  const pointer = await editor.spot(400, 300)
  await editor.page.mouse.move(pointer.x, pointer.y)
})

async function wheelZoom(...steps: number[]) {
  await editor.page.keyboard.down('Control')
  for (const step of steps) await editor.page.mouse.wheel(0, step)
  await editor.page.keyboard.up('Control')
}

test('wheel zoom updates viewport correctly', async () => {
  await wheelZoom(-100)
  await expect.poll(async () => (await editor.view()).zoom).toBeGreaterThan(1)
  await editor.canvas.waitForRender()

  // The point under the pointer stays under it.
  const at = await editor.spot(400, 300)
  await editor.lookAt({ zoom: 1, panX: 0, panY: 0 })
  const start = await editor.spot(400, 300)
  expect(at.x).toBeCloseTo(start.x, 0)
  expect(at.y).toBeCloseTo(start.y, 0)

  await wheelZoom(100)
  await expect.poll(async () => (await editor.view()).zoom).toBeLessThan(1)
})

test('wheel pan updates viewport correctly', async () => {
  await editor.page.mouse.wheel(100, 50)
  await expect.poll(() => editor.view()).toMatchObject({ zoom: 1, panX: -100, panY: -50 })
})

test('rapid wheel events are coalesced without errors', async () => {
  await wheelZoom(...Array.from({ length: 50 }, () => -5))
  await expect.poll(async () => (await editor.view()).zoom).toBeGreaterThan(1)
  await editor.canvas.waitForRender()
  const { zoom, panX, panY } = await editor.view()
  expect(zoom).toBeLessThan(256)
  expect([panX, panY].every(Number.isFinite)).toBe(true)
})

test('the canvas redraws a layer whose colour changed', async () => {
  const before = await editor.canvas.screenshotCanvas()
  await editor.page.evaluate(
    ({ id, fills }) => window.kalka?.getStore?.()?.updateNode(id, { fills }),
    { id: squares['Square 0'], fills: [solidPaint(1, 0, 0)] }
  )
  await expect.poll(async () => (await editor.canvas.screenshotCanvas()).equals(before)).toBe(false)
})

test('the canvas draws the selection and drops it again', async () => {
  const before = await editor.canvas.screenshotCanvas()
  const looksAsBefore = async () => (await editor.canvas.screenshotCanvas()).equals(before)
  await editor.select(squares['Square 0'])
  await expect.poll(looksAsBefore).toBe(false)
  await editor.press('Escape')
  await expect.poll(() => editor.selection()).toEqual([])
  await expect.poll(looksAsBefore).toBe(true)
})

test('benchmark: zoom/pan pipeline throughput', async () => {
  // Each gesture step runs on the main thread, so a slow one drops frames: keep it under 1 ms.
  const perCall = await editor.page.evaluate(() => {
    const store = window.kalka?.getStore?.()
    const canvas = document.querySelector('canvas[data-ready="1"]')
    if (!store || !canvas) throw new Error('No open document')
    const average = (step: (turn: number) => void) => {
      const calls = 500
      const start = performance.now()
      for (let turn = 0; turn < calls; turn++) step(turn)
      return (performance.now() - start) / calls
    }
    return {
      zoom: average((turn) => store.applyZoom(turn % 2 ? 1 : -1, 400, 300)),
      pan: average(() => store.pan(1, 1)),
      wheel: average(() =>
        canvas.dispatchEvent(
          new WheelEvent('wheel', {
            deltaY: -2,
            ctrlKey: true,
            clientX: 400,
            clientY: 300,
            bubbles: true,
            cancelable: true
          })
        )
      )
    }
  })
  for (const [gesture, ms] of Object.entries(perCall)) expect(ms, gesture).toBeLessThan(1)
})
