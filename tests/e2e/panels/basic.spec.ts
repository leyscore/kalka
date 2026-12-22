import { expect, test } from '@playwright/test'

import { boxOf, openEditor, useEditor } from '#tests/helpers/editor/session'

const editor = useEditor('/')

test('the layer list is as wide as it was dragged, also after a reload', async ({ page }) => {
  const fresh = await openEditor(page, '/')
  const list = page.getByTestId('layers-panel')
  const width = async () => (await boxOf(list)).width
  const before = await width()

  const handle = await boxOf(page.getByTestId('left-splitter-handle'))
  const at = { x: handle.x + handle.width / 2, y: handle.y + handle.height / 2 }
  await page.mouse.move(at.x, at.y)
  await page.mouse.down()
  await page.mouse.move(at.x + 80, at.y, { steps: 10 })
  await page.mouse.up()
  await expect.poll(width).toBeGreaterThan(before + 40)
  const dragged = await width()

  const saved = () =>
    page.evaluate(() => {
      // oxlint-disable-next-line kalka/no-direct-storage-access -- Waits for the width to be saved before the reload.
      return localStorage.getItem('kalka:editor-layout')
    })
  await expect.poll(saved).not.toBeNull()
  await page.reload()
  await fresh.canvas.waitForInit()
  expect(Math.abs((await width()) - dragged)).toBeLessThanOrEqual(2)
  fresh.expectNoCrash()
})

test('the shortcut hides both side panels, and brings them back', async () => {
  const panels = [
    editor.page.getByTestId('layers-panel'),
    editor.page.getByTestId('properties-panel')
  ]
  for (const shown of [false, true]) {
    await editor.press('Mod+Backslash')
    for (const panel of panels) await expect(panel).toBeVisible({ visible: shown })
    expect((await editor.view()).panels).toBe(shown)
  }
})

test('pressing a panel of the rail twice comes back to the layers', async () => {
  const rail = (name: string) => editor.page.getByTestId(`left-panel-${name}-tab`)
  await rail('history').click()
  await expect(rail('history')).toHaveAttribute('data-active', 'true')
  await rail('history').click()
  await expect(rail('history')).not.toHaveAttribute('data-active')
  await expect(rail('layers')).toHaveAttribute('data-active', 'true')

  // The layers have nothing to come back to: they stay.
  await rail('layers').click()
  await expect(rail('layers')).toHaveAttribute('data-active', 'true')
})

test('the canvas starts and ends on whole pixels at any width of the window', async ({ page }) => {
  const { canvas } = await openEditor(page, '/')
  const edges = () =>
    canvas.canvas.evaluate((drawn) => {
      const { left, right } = drawn.getBoundingClientRect()
      return `${left % 1} ${right % 1}`
    })
  for (const width of [1440, 1366, 1283]) {
    await page.setViewportSize({ width, height: 900 })
    await expect.poll(edges, `in a window ${width} wide`).toBe('0 0')
  }
})
