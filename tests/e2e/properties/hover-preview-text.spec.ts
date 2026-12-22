import { expect, test } from '@playwright/test'

import { solid, usePanel } from '#tests/helpers/panel'
import { propertySection } from '#tests/helpers/properties'

const BRAND = { r: 1, g: 0.2, b: 0.1, a: 1 }

/** A black text, selected, in a document with a spacing and a color for it to follow. */
let text = ''

const bench = usePanel('/?test', async (opened) => {
  await opened.page.setViewportSize({ width: 1280, height: 1200 })
  await opened.ask(({ editor, with: brand }) => {
    const { id } = editor.graph.createCollection('Tokens')
    editor.graph.createVariable('Tracking/Wide', 'FLOAT', id, 6)
    editor.graph.createVariable('Paint/Brand', 'COLOR', id, brand)
  }, BRAND)
  const look = { text: 'Hover preview', fontSize: 24, letterSpacing: 0, fills: [solid(0, 0, 0)] }
  text = await opened.shape('TEXT', [100, 100, 320, 80], look)
})

/** What the previews change, and the edit that undo would take back. */
async function state() {
  const { boundVariables, fills, ...layer } = await bench().read(
    text,
    'boundVariables',
    'fills',
    'fontFamily',
    'letterSpacing',
    'textAlignHorizontal',
    'textAlignVertical'
  )
  return {
    fontFamily: layer.fontFamily,
    align: layer.textAlignHorizontal,
    verticalAlign: layer.textAlignVertical,
    letterSpacing: layer.letterSpacing,
    fillRed: Math.round(fills[0].color.r * 100) / 100,
    bound: boundVariables,
    undoLabel: await bench().lastEdit()
  }
}

const typography = () => propertySection(bench().page, 'Typography')

test('hovering text alignment previews it, leaving reverts it and a click commits it', async () => {
  const { page } = bench()
  const before = await state()
  const center = typography().getByRole('button', {
    name: 'Align center horizontally',
    exact: true
  })
  await center.hover()
  await expect.poll(async () => (await state()).align).toBe('CENTER')
  expect((await state()).undoLabel).toBe(before.undoLabel)

  await page.mouse.move(600, 600)
  await expect.poll(async () => (await state()).align).toBe(before.align)
  expect((await state()).undoLabel).toBe(before.undoLabel)

  await typography().getByRole('button', { name: 'Align right', exact: true }).hover()
  await expect.poll(async () => (await state()).align).toBe('RIGHT')
  await typography().getByRole('button', { name: 'Align right', exact: true }).click()
  await page.mouse.move(600, 600)
  await expect.poll(async () => (await state()).align).toBe('RIGHT')
  expect((await state()).undoLabel).toBe('Change text alignment')

  await bench().canvas.undo()
  await expect.poll(async () => (await state()).align).toBe(before.align)
})

test('hovering vertical alignment previews it without a change', async () => {
  const { page } = bench()
  const before = await state()
  await typography().getByRole('button', { name: 'Align bottom', exact: true }).hover()
  await expect.poll(async () => (await state()).verticalAlign).toBe('BOTTOM')
  await page.mouse.move(600, 600)
  await expect.poll(async () => (await state()).verticalAlign).toBe(before.verticalAlign)
  expect((await state()).undoLabel).toBe(before.undoLabel)
})

test('hovering a font family previews it and Escape reverts it', async () => {
  const { page } = bench()
  const before = await state()
  await page.getByTestId('font-picker-trigger').click()
  const items = page.getByTestId('font-picker-item')
  await expect(items.nth(2)).toBeVisible()
  const family = (await items.nth(2).locator('span.truncate').textContent())?.trim() ?? ''
  expect(family).not.toBe(before.fontFamily)
  // Hover the family once the list has settled: fonts that finish loading redraw the list.
  await expect
    .poll(async () => {
      await items.filter({ hasText: family }).first().hover()
      return (await state()).fontFamily
    })
    .toBe(family)
  expect((await state()).undoLabel).toBe(before.undoLabel)

  await page.keyboard.press('Escape')
  await expect.poll(async () => (await state()).fontFamily).toBe(before.fontFamily)
  expect((await state()).undoLabel).toBe(before.undoLabel)
})

test('hovering a number variable previews its value and choosing one binds it', async () => {
  const { page } = bench()
  const before = await state()
  const field = typography().locator('[data-property="letterSpacing"]')
  await field.getByRole('button', { name: 'Apply variable' }).click()
  await page.getByRole('option', { name: 'Tracking/Wide' }).hover()
  await expect.poll(async () => (await state()).letterSpacing).toBe(6)
  expect((await state()).undoLabel).toBe(before.undoLabel)

  await page.keyboard.press('Escape')
  await expect.poll(async () => (await state()).letterSpacing).toBe(before.letterSpacing)
  expect((await state()).bound.letterSpacing).toBeUndefined()

  await field.getByRole('button', { name: 'Apply variable' }).click()
  await page.getByRole('option', { name: 'Tracking/Wide' }).click()
  await expect(field).toContainText('Tracking/Wide')
  expect((await state()).letterSpacing).toBe(6)
})

test('hovering a color variable previews it on the fill and Escape reverts it', async () => {
  const { page } = bench()
  const before = await state()
  const fill = propertySection(page, 'Fill')
  await fill.getByRole('button', { name: 'Apply variable' }).click()
  await page.getByRole('option', { name: 'Paint/Brand' }).hover()
  await expect.poll(async () => (await state()).fillRed).toBe(1)
  expect((await state()).undoLabel).toBe(before.undoLabel)

  await page.keyboard.press('Escape')
  await expect.poll(async () => (await state()).fillRed).toBe(0)
  expect((await state()).bound['fills/0/color']).toBeUndefined()
})
