import type { Tool } from '@kalka/vue'

import { expect, test, useEditorSetup } from '#tests/e2e/fixtures'
import { getPageChildren } from '#tests/helpers/store'
import {
  toolbarFlyoutItemTestId,
  toolbarFlyoutTestId,
  toolbarToolTestId
} from '#tests/helpers/test-ids'

const editor = useEditorSetup()

const button = (tool: Tool) => editor.page.getByTestId(toolbarToolTestId(tool))
/** The arrow that opens the tools grouped under `tool`. */
const arrow = (tool: Tool) => editor.page.getByTestId(toolbarFlyoutTestId(tool))
const option = (tool: Tool) => editor.page.getByTestId(toolbarFlyoutItemTestId(tool))

/** The option is shown ticked and highlighted as the group's tool, or as one of the others. */
async function expectOption(tool: Tool, { chosen }: { chosen: boolean }) {
  const item = option(tool)
  await expect(item).toBeVisible()
  await expect(item).toHaveAttribute('role', 'menuitemradio')
  await expect(item).toHaveAttribute('aria-checked', String(chosen))
  await expect(item.locator('[data-slot="flyout-item-indicator"] svg')).toHaveCount(chosen ? 1 : 0)
  if (chosen) await expect(item).toHaveAttribute('data-active', 'true')
  else await expect(item).not.toHaveAttribute('data-active', 'true')
}

async function closeFlyout() {
  await editor.canvas.pressKey('Escape')
  await expect(editor.page.getByRole('menu')).toHaveCount(0)
}

async function layers(type: string) {
  return (await getPageChildren(editor.page)).filter((node) => node.type === type)
}

/** Clicks a path's points with the pen, starting from another tool. */
async function clickWithPen(...points: [x: number, y: number][]) {
  await editor.canvas.pressKey('p')
  for (const [x, y] of points) {
    await editor.canvas.click(x, y)
    await editor.canvas.waitForRender()
  }
}

async function finishPen(key: 'Enter' | 'Escape') {
  await editor.canvas.pressKey(key)
  await editor.canvas.waitForRender()
}

test.afterEach(() => editor.canvas.assertNoErrors())

test('shapes flyout opens', async () => {
  await arrow('RECTANGLE').click()
  await expectOption('RECTANGLE', { chosen: true })
  await expectOption('POLYGON', { chosen: false })
  await closeFlyout()
})

const SHAPES: { tool: Tool; from: [number, number]; to: [number, number] }[] = [
  { tool: 'POLYGON', from: [300, 200], to: [400, 300] },
  { tool: 'STAR', from: [150, 150], to: [250, 250] }
]
for (const { tool, from, to } of SHAPES) {
  test(`choosing ${tool} in the flyout draws a ${tool} node`, async () => {
    await arrow('RECTANGLE').click()
    await option(tool).click()
    await expect(button(tool)).toHaveAttribute('aria-pressed', 'true')

    await editor.canvas.drag(...from, ...to)
    await editor.canvas.waitForRender()
    expect(await layers(tool)).toHaveLength(1)
  })
}

test('shape flyout remembers its selection independently of the active tool', async () => {
  await editor.canvas.pressKey('f')
  await expect(button('STAR')).toHaveAttribute('aria-pressed', 'false')

  await arrow('RECTANGLE').click()
  await expectOption('STAR', { chosen: true })
  await expectOption('RECTANGLE', { chosen: false })

  // Pointing at another option highlights it without choosing it.
  await option('RECTANGLE').hover()
  await expect(option('RECTANGLE')).toHaveAttribute('data-highlighted', '')
  await expectOption('STAR', { chosen: true })
  await closeFlyout()
})

test('Pen creates VECTOR node with 3 vertices on Enter', async () => {
  await clickWithPen([100, 400], [200, 400], [200, 480])
  await finishPen('Enter')

  const path = (await layers('VECTOR')).at(-1)
  expect(path?.vectorNetwork?.vertices).toHaveLength(3)
})

test('Pen Escape with 2 vertices cancels path without creating node', async () => {
  const before = await layers('VECTOR')
  await clickWithPen([350, 400], [440, 400])
  await finishPen('Escape')
  expect(await layers('VECTOR')).toHaveLength(before.length)
})

test('Pen close path creates VECTOR with closed region', async () => {
  const before = await layers('VECTOR')
  const start: [number, number] = [500, 200]
  await clickWithPen(start, [580, 200], [540, 270], start)

  const after = await layers('VECTOR')
  expect(after.length).toBeGreaterThan(before.length)
  expect(after.at(-1)?.vectorNetwork?.regions.length).toBeGreaterThan(0)
})

test('Frame flyout shows Frame and Section items', async () => {
  await editor.canvas.pressKey('f')
  await expect(button('FRAME')).toHaveAttribute('aria-pressed', 'true')

  // The arrow says whether its menu is open; only the button beside it shows the tool is on.
  for (const state of ['closed', 'open']) {
    if (state === 'open') await arrow('FRAME').click()
    await expect(arrow('FRAME')).toHaveAttribute('data-state', state)
    await expect(arrow('FRAME')).not.toHaveAttribute('data-active', 'true')
  }
  await expectOption('FRAME', { chosen: true })
  await expectOption('SECTION', { chosen: false })

  await option('SECTION').hover()
  await expect(option('SECTION')).toHaveAttribute('data-highlighted', '')
  await expectOption('FRAME', { chosen: true })
  await closeFlyout()
})

test('the hand is chosen in the menu of the move tool, whose button then gives it', async () => {
  await editor.canvas.pressKey('v')
  await arrow('SELECT').click()
  await option('HAND').click()
  await expect(button('HAND')).toHaveAttribute('aria-pressed', 'true')
})

test('the canvas shows its own arrow for the move tool, and a hand for the hand', async () => {
  const canvas = editor.page.getByTestId('canvas-element')
  await editor.canvas.pressKey('v')
  await expect(canvas).toHaveCSS('cursor', /^url\("data:image\/svg\+xml.*4 4, default$/)
  await editor.canvas.pressKey('h')
  await expect(canvas).toHaveCSS('cursor', 'grab')
})
