import { expect, test } from '@playwright/test'

import { box, evenPadding, place } from '#tests/helpers/editor/layout'
import { boxOf, useEditor, type Point } from '#tests/helpers/editor/session'

const editor = useEditor('/')
let stackId = ''

/** Points of the stack below: its top padding, and the gap between its two children. */
const TOP_PADDING = { x: 300, y: 130 }
const GAP = { x: 300, y: 184 }

test.beforeEach(async () => {
  const { Stack } = await editor.arrange([
    {
      type: 'FRAME',
      name: 'Stack',
      ...place(160, 120, 280, 160),
      layoutMode: 'VERTICAL',
      itemSpacing: 8,
      ...evenPadding(20),
      holds: [box('Above', 120, 40), box('Below', 120, 40)]
    }
  ])
  stackId = Stack
  await editor.select(Stack)
})

const popover = () => editor.page.getByTestId('auto-layout-value-editor')
const stack = () => editor.layer(stackId)

/** Double-clicks a band of the stack, which opens its value to edit. */
async function openValue({ x, y }: Point) {
  const at = await editor.spot(x, y)
  await editor.page.mouse.move(at.x, at.y)
  await editor.canvas.waitForRender()
  await editor.doubleClick(x, y)
  await expect(popover()).toBeVisible()
}

/** Drags the opened value sideways, which raises it and closes the editor. */
async function scrubValue() {
  await editor.canvas.dragNumberField(popover().getByTestId('auto-layout-value-input'), 40)
}

test('double-clicking an auto-layout padding handle opens a scrub editor', async () => {
  await openValue(TOP_PADDING)
  await expect(popover().getByRole('spinbutton')).toHaveAttribute('aria-valuenow', '20')
  await scrubValue()

  await expect(popover()).toHaveCount(0)
  expect((await stack()).paddingTop).toBeGreaterThan(20)
  expect(await stack()).toMatchObject({ paddingBottom: 20, itemSpacing: 8 })
  await editor.press('Mod+z')
  await expect.poll(async () => (await stack()).paddingTop).toBe(20)
})

test('double-clicking an auto-layout gap edits it like a padding, as in Figma', async () => {
  await openValue(GAP)
  await expect(popover().getByRole('spinbutton')).toHaveAttribute('aria-valuenow', '8')
  await scrubValue()

  await expect(popover()).toHaveCount(0)
  expect((await stack()).itemSpacing).toBeGreaterThan(8)
  expect(await stack()).toMatchObject(evenPadding(20))
  await editor.press('Mod+z')
  await expect.poll(async () => (await stack()).itemSpacing).toBe(8)
})

test('Escape right after opening closes the value editor and changes nothing', async () => {
  await openValue(TOP_PADDING)
  await editor.page.keyboard.press('Escape')
  await expect(popover()).toHaveCount(0)
  expect((await stack()).paddingTop).toBe(20)
  expect(await editor.selection()).toEqual([stackId])
})

test('Escape while typing a value closes the editor and puts the old value back', async () => {
  await openValue(TOP_PADDING)
  await popover().getByRole('spinbutton').click()
  await popover().getByRole('spinbutton').fill('64')
  await editor.page.keyboard.press('Escape')
  await expect(popover()).toHaveCount(0)
  expect((await stack()).paddingTop).toBe(20)
  expect(await editor.selection()).toEqual([stackId])
})

test('clicking the canvas closes the auto-layout padding editor', async () => {
  await openValue(TOP_PADDING)
  await editor.click(80, 80)
  await expect(popover()).toHaveCount(0)
})

test('auto-layout padding editor follows canvas pan while open', async () => {
  await openValue(TOP_PADDING)
  const before = await boxOf(popover())

  const { x, y } = await editor.spot(80, 80)
  await editor.page.mouse.move(x, y)
  await editor.page.mouse.wheel(-40, 0)
  await expect.poll(async () => (await boxOf(popover())).x).toBeCloseTo(before.x + 40, -1)
})

test('selecting another layer closes the value editor and keeps the value it had', async () => {
  await openValue(TOP_PADDING)
  await scrubValue()
  await openValue(TOP_PADDING)
  const { paddingTop, childIds } = await stack()
  expect(paddingTop).toBeGreaterThan(20)

  await editor.select(childIds[1])
  await expect(popover()).toHaveCount(0)
  expect((await stack()).paddingTop).toBe(paddingTop)
})

test('deleting the frame closes its value editor', async () => {
  await openValue(TOP_PADDING)
  // As an agent would: the keyboard is in the value editor.
  await editor.page.evaluate((id) => window.kalka?.getStore?.()?.graph.deleteNode(id), stackId)
  await expect(popover()).toHaveCount(0)
})
