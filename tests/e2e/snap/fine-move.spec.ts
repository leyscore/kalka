import { expect, test } from '@playwright/test'

import { box } from '#tests/helpers/editor/layout'
import { useEditor } from '#tests/helpers/editor/session'
import { propertyField } from '#tests/helpers/properties'

const editor = useEditor('/')

const field = () => propertyField(editor.page, 'x')
const input = () => field().getByRole('spinbutton', { name: 'X Axis' })

async function place() {
  const { x, y } = await editor.selected()
  return { x, y }
}

/** A selected square at this place, seen from close enough for the pixel grid to show. */
async function squareAt(x: number, y: number) {
  const { Square } = await editor.arrange([box('Square', 10, 10, x, y)])
  await editor.lookAt({ zoom: 20, panX: 100, panY: 0 })
  await editor.select(Square)
}

/** Holds the square and moves the pointer by whole pixels of the screen, 20 to one of the page. */
async function hold(dx: number, dy: number) {
  const { mouse } = editor.page
  const spot = await editor.spot(15, 25)
  await mouse.move(spot.x, spot.y)
  await mouse.down()
  await mouse.move(spot.x + dx, spot.y + dy, { steps: 6 })
}

test.afterEach(() => editor.page.mouse.up())

test('a layer off the pixel grid is dragged by a fraction of a pixel, which X shows', async () => {
  await squareAt(10.4, 20)
  await expect(field()).toHaveAttribute('aria-valuenow', '10.4')

  await hold(6, 6)
  const moved = { x: expect.closeTo(10.7, 6), y: 20 }
  expect(await place()).toEqual(moved)
  await editor.page.mouse.up()
  expect(await place()).toEqual(moved)
  await expect(field()).toHaveAttribute('aria-valuenow', '10.7')

  await editor.press('Mod+z')
  await expect.poll(place).toEqual({ x: 10.4, y: 20 })
})

test('a layer on the pixel grid stays on it', async () => {
  await squareAt(10, 20)
  await hold(6, 12)
  await editor.page.mouse.up()
  expect(await place()).toEqual({ x: 10, y: 21 })
})

test('X takes a typed fraction, and Alt with an arrow adds a tenth', async () => {
  await squareAt(10.4, 20)
  await field().click()
  await input().press('Alt+ArrowUp')
  await expect(input()).toHaveValue('10.5')
  await input().fill('10.35')
  await input().press('Enter')
  await expect(field()).toHaveAttribute('aria-valuenow', '10.35')
  expect((await place()).x).toBeCloseTo(10.35, 6)
})

test('opening X and leaving it moves nothing', async () => {
  await squareAt(10.4321, 20)
  await field().click()
  await expect(input()).toHaveValue('10.43')
  await input().press('Tab')
  await expect(field()).not.toHaveAttribute('data-editing')
  expect(await place()).toEqual({ x: 10.4321, y: 20 })
})
