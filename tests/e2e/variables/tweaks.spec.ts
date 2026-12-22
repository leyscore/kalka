import { expect, test, type Page } from '@playwright/test'

import { CanvasHelper } from '#tests/helpers/canvas'
import { openLayerSection } from '#tests/helpers/properties'

/** A screen with padding, a gap, rounded corners, a heading and a colored button. */
async function screen(page: Page) {
  await page.goto('/?test')
  await new CanvasHelper(page).waitForInit()
  return page.evaluate(() => {
    const editor = window.kalka?.getStore?.()
    if (!editor) throw new Error('Editor unavailable')
    const frame = editor.createShape('FRAME', 100, 100, 480, 360)
    editor.updateNode(frame, {
      name: 'Home',
      layoutMode: 'VERTICAL',
      paddingTop: 32,
      paddingBottom: 32,
      paddingLeft: 32,
      paddingRight: 32,
      itemSpacing: 16,
      cornerRadius: 16
    })
    const button = editor.createShape('FRAME', 0, 0, 160, 40, frame)
    editor.updateNode(button, {
      cornerRadius: 8,
      fills: [{ type: 'SOLID', color: { r: 0.4, g: 0.2, b: 0.9, a: 1 }, opacity: 1, visible: true }]
    })
    editor.select([frame])
    return frame
  })
}

function padding(page: Page, id: string) {
  return page.evaluate((frame) => window.kalka?.getStore?.().graph.getNode(frame)?.paddingTop, id)
}

test('tweaks restyle a whole screen and save presets', async ({ page }) => {
  const frame = await screen(page)
  await openLayerSection(page, 'tweaks')
  const section = page.getByTestId('tweaks-section')
  await section.getByRole('button', { name: 'Create tweaks' }).click()

  const spacing = section.getByRole('slider', { name: 'Spacing' })
  await expect(spacing).toBeVisible()
  await expect(section.getByRole('slider', { name: 'Corners' })).toBeVisible()
  await expect(section.getByRole('slider', { name: 'Accent' })).toBeVisible()

  // Moving the slider moves every spacing value of the screen.
  await spacing.focus()
  await page.keyboard.press('End')
  await expect.poll(() => padding(page, frame)).toBe(64)

  // A preset keeps the position; resetting and applying it brings it back.
  await section.getByTestId('tweak-preset-save').click()
  await page.getByTestId('tweak-preset-name').fill('Airy')
  await page.keyboard.press('Enter')
  await spacing.dblclick()
  await expect.poll(() => padding(page, frame)).toBe(32)
  await section.getByRole('button', { name: 'Airy' }).click()
  await expect.poll(() => padding(page, frame)).toBe(64)

  // Undo takes the preset back off.
  await section.getByRole('heading', { name: 'Tweaks' }).click()
  await page.keyboard.press('ControlOrMeta+z')
  await expect.poll(() => padding(page, frame)).toBe(32)
})

test('removing tweaks keeps the screen as it looks', async ({ page }) => {
  const frame = await screen(page)
  await openLayerSection(page, 'tweaks')
  const section = page.getByTestId('tweaks-section')
  await section.getByRole('button', { name: 'Create tweaks' }).click()
  const spacing = section.getByRole('slider', { name: 'Spacing' })
  await spacing.focus()
  await page.keyboard.press('End')
  await expect.poll(() => padding(page, frame)).toBe(64)

  await section.getByRole('button', { name: 'More tweak options' }).click()
  await page.getByRole('menuitem', { name: 'Remove tweaks' }).click()
  await expect(spacing).toBeHidden()
  await expect.poll(() => padding(page, frame)).toBe(64)
  const bound = await page.evaluate(
    (id) => Object.keys(window.kalka?.getStore?.().graph.getNode(id)?.boundVariables ?? {}),
    frame
  )
  expect(bound).toEqual([])
})

function fill(page: Page, id: string) {
  return page.evaluate((frame) => {
    const graph = window.kalka?.getStore?.().graph
    const paint = graph?.getNode(frame)?.fills[0]
    if (paint?.type !== 'SOLID') return undefined
    const { r, g, b } = paint.color
    return [r, g, b].map((channel) => Math.round(channel * 255))
  }, id)
}

test('color swatches and dark mode are one click each', async ({ page }) => {
  const frame = await screen(page)
  await page.evaluate((id) => {
    window.kalka?.getStore?.().updateNode(id, {
      fills: [{ type: 'SOLID', color: { r: 1, g: 1, b: 1, a: 1 }, opacity: 1, visible: true }]
    })
  }, frame)
  await openLayerSection(page, 'tweaks')
  const section = page.getByTestId('tweaks-section')
  await section.getByRole('button', { name: 'Create tweaks' }).click()

  // Dark mode turns the white page dark, and back.
  const dark = section.getByRole('switch', { name: 'Dark mode' })
  await dark.click()
  await expect.poll(async () => (await fill(page, frame))?.[0] ?? 255).toBeLessThan(60)
  await dark.click()
  await expect.poll(() => fill(page, frame)).toEqual([255, 255, 255])

  // A swatch gives the accent its exact color.
  await section.getByRole('radio', { name: '#2F5BEA' }).click()
  await expect(section.getByRole('radio', { name: '#2F5BEA' })).toHaveAttribute(
    'aria-checked',
    'true'
  )
})

test('arrow keys on a focused slider change the tweak, not the selected screen', async ({
  page
}) => {
  const frame = await screen(page)
  await openLayerSection(page, 'tweaks')
  const section = page.getByTestId('tweaks-section')
  await section.getByRole('button', { name: 'Create tweaks' }).click()
  const spacing = section.getByRole('slider', { name: 'Spacing' })
  await spacing.focus()
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Shift+ArrowUp')
  await expect.poll(() => padding(page, frame)).toBeGreaterThan(32)
  const x = await page.evaluate((id) => window.kalka?.getStore?.().graph.getNode(id)?.x, frame)
  expect(x).toBe(100)
})

test('a right click on a preset renames it', async ({ page }) => {
  await screen(page)
  await openLayerSection(page, 'tweaks')
  const section = page.getByTestId('tweaks-section')
  await section.getByRole('button', { name: 'Create tweaks' }).click()
  await section.getByTestId('tweak-preset-save').click()
  await page.getByTestId('tweak-preset-name').fill('Airy')
  await page.keyboard.press('Enter')
  await section.getByRole('button', { name: 'Airy' }).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Rename' }).click()
  await page.getByRole('textbox', { name: 'Preset name' }).fill('Calm')
  await page.keyboard.press('Enter')
  await expect(section.getByRole('button', { name: 'Calm' })).toBeVisible()
})
