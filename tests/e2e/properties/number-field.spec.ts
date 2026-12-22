import { expect, test } from '@playwright/test'

import { usePanel } from '#tests/helpers/panel'
import { propertyField } from '#tests/helpers/properties'

const bench = usePanel()

const field = () => propertyField(bench().page, 'x')
const input = () => field().getByRole('spinbutton', { name: 'X Axis' })
const positions = () => bench().selection('x')
const shownPosition = async () => Number(await field().getAttribute('aria-valuenow'))

/** Turns the field into its input, as a click does, then types into it. */
async function enter(value: string, end?: 'Escape') {
  await field().click()
  await bench().type(input(), value, end)
}

test.beforeEach(async () => {
  await bench().canvas.clearCanvas()
  await bench().canvas.drawRect(120, 100, 80, 80)
})

test('NumberField commits arithmetic and relative expressions', async () => {
  const start = await shownPosition()
  await field().click()
  // While it is edited, its input is the spin button, and the only one.
  await expect(field()).not.toHaveAttribute('role')
  await expect(field().getByRole('spinbutton')).toHaveCount(1)
  await expect(input()).toHaveAttribute('role', 'spinbutton')
  await expect(input()).toHaveAttribute('aria-label', 'X Axis')

  await bench().type(input(), '*2')
  expect(await positions()).toEqual([start * 2])
  await enter('+10')
  expect(await positions()).toEqual([start * 2 + 10])
  await expect(field()).toHaveAttribute('aria-valuenow', `${start * 2 + 10}`)
  bench().canvas.assertNoErrors()
})

test('a negative value typed over the selected value replaces it', async () => {
  await field().click({ clickCount: 3 })
  const { keyboard } = bench().page
  await keyboard.type('-12')
  await keyboard.press('Enter')
  await expect.poll(positions).toEqual([-12])
})

test('NumberField invalid input and Escape restore the previous value', async () => {
  // Giving up puts back the exact position, not the rounded one the field shows.
  const exact = await positions()
  await field().click()
  await input().fill('77')
  await expect.poll(positions).toEqual([77])
  await input().press('Escape')
  await expect.poll(positions).toEqual(exact)

  await enter('constructor')
  expect(await positions()).toEqual(exact)
  await expect(field()).not.toHaveAttribute('data-editing')
  bench().canvas.assertNoErrors()
})

test('NumberField Arrow keys honor Shift and Alt multipliers', async () => {
  const start = await shownPosition()
  await field().click()
  for (const key of ['ArrowUp', 'Shift+ArrowUp', 'Alt+ArrowDown', 'Enter']) await input().press(key)
  await bench().canvas.waitForRender()
  expect(await positions()).toEqual([start + 10.9])
  bench().canvas.assertNoErrors()
})

test.describe('with two layers selected', () => {
  test.beforeEach(async () => {
    await bench().canvas.drawRect(300, 100, 80, 80)
    await bench().canvas.selectAll()
    await bench().canvas.waitForRender()
  })

  test('mixed numeric edits cancel per-node values and commit zero in one undo step', async () => {
    const apart = await positions()
    await field().click()
    await input().fill('77')
    expect(await positions()).toEqual([77, 77])
    await input().press('Escape')
    expect(await positions()).toEqual(apart)

    await enter('0')
    expect(await positions()).toEqual([0, 0])
    await bench().ask(({ editor }) => editor.undoAction(), null)
    expect(await positions()).toEqual(apart)
  })

  test('NumberField exposes mixed state through canonical data attributes', async () => {
    await expect(field()).toHaveAttribute('data-mixed')
    await expect(field()).not.toHaveAttribute('aria-valuenow')
    bench().canvas.assertNoErrors()
  })
})
