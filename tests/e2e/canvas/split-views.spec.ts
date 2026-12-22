import { expect, test } from '@playwright/test'

import { boxOf, openEditor } from '#tests/helpers/editor/session'
import { openAppMenu } from '#tests/helpers/menu'

test('the canvas splits into two views, resized by their edge and closed one by one', async ({
  page
}) => {
  const editor = await openEditor(page, '/')
  const titles = page.locator('[data-slot="canvas-pane-header"]')
  const views = page.locator('[data-active-pane]')
  // A view draws and takes the pointer only once its own canvas is ready.
  const drawing = page.getByTestId('canvas-element').and(page.locator('[data-ready="1"]'))
  const widths = () =>
    Promise.all([0, 1].map(async (index) => (await boxOf(views.nth(index))).width))
  const expectActive = async (index: number) => {
    await expect(views.nth(index)).toHaveAttribute('data-active-pane', 'true')
    await expect(titles.nth(index)).toHaveAttribute('data-active', 'true')
  }

  await expect(titles).toHaveCount(0)
  await editor.draw('r', 140, 180, 180, 120)
  await (await openAppMenu(page, 'View')).getByRole('menuitem', { name: 'Split right' }).click()
  for (const pair of [titles, views, drawing]) await expect(pair).toHaveCount(2)
  await expectActive(1)
  await expect(titles.nth(1)).toContainText('Page 1')
  await expect(titles.nth(1)).toContainText('100%')
  const [left, right] = await widths()
  expect(Math.min(left, right)).toBeGreaterThan(300)

  await views.first().click({ position: { x: 100, y: 100 } })
  await expectActive(0)

  const edge = await boxOf(page.locator('[data-split-id]').first())
  const middle = edge.y + edge.height / 2
  await page.mouse.move(edge.x, middle)
  await page.mouse.down()
  await page.mouse.move(edge.x + 100, middle)
  await page.mouse.up()
  const [wider, narrower] = await widths()
  expect(wider).toBeGreaterThan(left)
  expect(narrower).toBeLessThan(right)

  await titles.first().getByRole('button', { name: 'Close view' }).click()
  await expect(views).toHaveCount(1)
  await expect(titles).toHaveCount(0)
  await expect(drawing).toHaveCount(1)
  editor.expectNoCrash()
})
