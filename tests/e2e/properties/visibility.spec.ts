import { expect, test, type Locator } from '@playwright/test'

import { usePanel } from '#tests/helpers/panel'
import { propertyItems, propertySection } from '#tests/helpers/properties'

const bench = usePanel()

const section = (name: string) => propertySection(bench().page, name)
const eye = (of: Locator) => of.getByRole('button', { name: 'Toggle visibility' })
const paintShown = (list: 'fills' | 'strokes') => async () =>
  (await bench().selection(list)).map(([paint]) => paint.visible)

/** Hides then shows again with the same button, checking what it wrote each time. */
async function hideAndShow(button: Locator, shown: () => Promise<boolean[]>) {
  await expect(button).toBeVisible()
  expect(await shown()).toEqual([true])
  for (const visible of [false, true]) {
    await button.click()
    await expect.poll(shown).toEqual([visible])
  }
}

test('fill visibility supports repeat click and undo redo', async () => {
  const { canvas, page } = bench()
  await canvas.drawRect(120, 120, 120, 80)
  await hideAndShow(eye(propertyItems(page, 'fills').first()), paintShown('fills'))
  await canvas.undo()
  expect(await paintShown('fills')()).toEqual([false])
  await canvas.redo()
  expect(await paintShown('fills')()).toEqual([true])
})

test('empty list sections expose semantic empty state', async () => {
  await expect(section('Fill')).not.toHaveAttribute('data-empty')
  for (const list of ['Stroke', 'Effects', 'Export'])
    await expect(section(list)).toHaveAttribute('data-empty', '')
})

test('stroke visibility supports repeat click and undo redo', async () => {
  const { canvas, page } = bench()
  await section('Stroke').getByRole('button', { name: 'Add stroke' }).click()
  await expect(section('Stroke')).not.toHaveAttribute('data-empty')
  await hideAndShow(eye(propertyItems(page, 'strokes').first()), paintShown('strokes'))
  await canvas.undo()
  expect(await paintShown('strokes')()).toEqual([false])
  await canvas.redo()
  expect(await paintShown('strokes')()).toEqual([true])
})

test('multi-selection list add is one undo step', async () => {
  const { canvas } = bench()
  await canvas.clearCanvas()
  for (const x of [100, 240]) await canvas.drawRect(x, 100, 80, 80)
  await canvas.selectAll()
  const strokes = async () => (await bench().selection('strokes')).map(({ length }) => length)
  await section('Stroke').getByRole('button', { name: 'Add stroke' }).click()
  await expect.poll(strokes).toEqual([1, 1])
  await canvas.undo()
  expect(await strokes()).toEqual([0, 0])
})

test('appearance visibility supports repeat click and undo redo in one step', async () => {
  const { canvas } = bench()
  await canvas.clearCanvas()
  await canvas.drawRect(100, 100, 80, 80)
  const shown = () => bench().selection('visible')
  await hideAndShow(eye(section('Appearance')), shown)
  // Each click is a step of its own.
  for (const visible of [false, true]) {
    await canvas.undo()
    expect(await shown()).toEqual([visible])
  }
})
