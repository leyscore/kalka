import { expect, test } from '@playwright/test'

import { box } from '#tests/helpers/editor/layout'
import { useEditor } from '#tests/helpers/editor/session'

const editor = useEditor('/')

interface Snapping {
  objects: boolean
  pixelGrid: boolean
}

async function setSnapping(snapping: Snapping) {
  await editor.page.evaluate((next) => {
    const state = window.kalka?.getStore?.().state
    if (state) state.snappingPreferences = { geometry: true, ...next }
  }, snapping)
}

/** The lines shown while a layer is held against another. */
function guides() {
  return editor.page.evaluate(() => window.kalka?.getStore?.().state.snapGuides ?? [])
}

async function selectedAt() {
  const { x, y } = await editor.selected()
  return { x, y }
}

/**
 * Holds the canvas at a point, and moves it by steps that are whole for the pointer: the browser
 * reports whole pixels, and the canvas may start on a fraction of one.
 */
async function hold(x: number, y: number) {
  const { mouse } = editor.page
  const spot = await editor.spot(x, y)
  const from = { x: Math.ceil(spot.x), y: Math.ceil(spot.y) }
  await mouse.move(from.x, from.y)
  await mouse.down()
  return {
    to: (dx: number, dy = 0) => mouse.move(from.x + dx, from.y + dy, { steps: 12 }),
    release: () => mouse.up()
  }
}

/** Two squares side by side, the right one selected. */
async function drawPair() {
  const { Right } = await editor.arrange([
    box('Left', 80, 80, 100, 100),
    box('Right', 80, 80, 300, 100)
  ])
  await editor.select(Right)
}

test.afterEach(async () => {
  await editor.page.keyboard.up('Control')
  await editor.page.mouse.up()
})

for (const { what, near, caught, x, line } of [
  { what: 'edge to edge', near: -110, caught: -118, x: 180, line: 180 },
  { what: 'center to center', near: -190, caught: -198, x: 100, line: 140 }
]) {
  test(`a layer dragged ${what} is caught, with a line that says so`, async () => {
    await setSnapping({ objects: true, pixelGrid: false })
    await drawPair()
    const drag = await hold(340, 140)
    await drag.to(near)
    const free = await editor.canvas.screenshotCanvas()
    expect(await guides()).not.toContainEqual(expect.objectContaining({ axis: 'x' }))

    await drag.to(caught)
    expect(await selectedAt()).toEqual({ x, y: 100 })
    expect(await guides()).toContainEqual({ axis: 'x', position: line, from: 100, to: 180 })
    await editor.canvas.waitForRender()
    expect((await editor.canvas.screenshotCanvas()).equals(free)).toBe(false)

    await drag.release()
    expect(await selectedAt()).toEqual({ x, y: 100 })
    expect(await guides()).toEqual([])
  })
}

test('a layer keeps its fraction of a pixel until the pixel grid takes it away', async () => {
  await setSnapping({ objects: false, pixelGrid: false })
  const { Square } = await editor.arrange([box('Square', 80, 80, 120.25, 100.25)])
  await editor.select(Square)
  const free = await hold(160, 140)
  await free.to(6, 7)
  await free.release()
  expect(await selectedAt()).toEqual({ x: 126.25, y: 107.25 })

  await setSnapping({ objects: false, pixelGrid: true })
  const rounded = await hold(166, 147)
  await rounded.to(7, 8)
  expect(await guides()).toEqual([])
  if (process.platform === 'darwin') {
    expect(await editor.canvas.screenshotCanvas()).toMatchSnapshot(
      'pixel-rounding-without-guides.png'
    )
  }
  await rounded.release()
  expect(await selectedAt()).toEqual({ x: 133, y: 115 })
})

test('Control lets a layer pass by the others without being caught', async () => {
  await setSnapping({ objects: true, pixelGrid: true })
  await drawPair()
  const drag = await hold(340, 140)
  await editor.page.keyboard.down('Control')
  await drag.to(-118, 7)
  expect(await selectedAt()).toEqual({ x: 182, y: 107 })
  expect(await guides()).toEqual([])
  await editor.page.keyboard.up('Control')
  await drag.release()
  expect(await selectedAt()).toEqual({ x: 182, y: 107 })
})
