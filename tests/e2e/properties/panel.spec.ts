import type { Locator } from '@playwright/test'

import type { SceneNode } from '@kalka/scene-graph'

import { expect, test } from '#tests/e2e/fixtures'
import { expectDefined } from '#tests/helpers/assert'
import { usePanel } from '#tests/helpers/panel'
import { propertyField, propertyItems, propertySection } from '#tests/helpers/properties'

const bench = usePanel()

const section = (name: string) => propertySection(bench().page, name)
const field = (property: string) => propertyField(bench().page, property)
const firstFill = () => propertyItems(bench().page, 'fills').first()
const swatch = () => firstFill().getByTestId('fill-picker-swatch')
const bounds = async (part: Locator) => expectDefined(await part.boundingBox(), 'bounds')
const tooltips = () => bench().page.getByRole('tooltip')

/** The page holds nothing but one 80 × 80 rectangle, selected. */
async function freshRectangle(x = 200, y = 200) {
  await bench().canvas.clearCanvas()
  await bench().canvas.drawRect(x, y, 80, 80)
}

/** A one-mode variable, not yet used by any layer. */
function addVariable(name: string) {
  return bench().ask(({ editor, with: label }) => {
    const red = { r: 1, g: 0, b: 0, a: 1 }
    const { id: collection } = editor.graph.createCollection('Colors')
    const { id } = editor.graph.createVariable(label, 'COLOR', collection, red)
    editor.state.sceneVersion++
    return id
  }, name)
}

/** The color the selected layer's first fill shows, and the variable it follows. */
async function fillPaint() {
  const [{ boundVariables, fills }] = await bench().readAll('selection', 'fills', 'boundVariables')
  return { color: fills[0]?.color, binding: boundVariables['fills/0/color'] }
}

/** Clicks a button of the panel, then reads one property of the selected layer. */
async function press<Key extends keyof SceneNode>(button: Locator, reads: Key) {
  await button.click()
  await bench().canvas.waitForRender()
  return (await bench().selection(reads))[0]
}

test('property sections are always expanded (no collapse on title click)', async () => {
  await freshRectangle()
  const inside = section('Appearance').getByRole('combobox', { name: 'Blend mode' })
  await expect(inside).toBeVisible()
  // As in Figma, a title is only a title.
  await section('Appearance').getByText('Appearance', { exact: true }).first().click()
  await expect(inside).toBeVisible()
})

test.describe('the variable button of a field', () => {
  const button = () => section('Appearance').getByRole('button', { name: 'Apply variable' }).first()
  const picker = () => bench().page.getByRole('dialog', { name: 'Apply variable' })

  test('appearance fields share control height and show variable actions', async () => {
    await freshRectangle()
    for (const name of ['Opacity', 'Radius'])
      await expect(section('Appearance').getByRole('spinbutton', { name })).toHaveCSS(
        'height',
        '28px'
      )

    // The button waits for the pointer, so a field at rest only shows its value.
    await expect(button()).toHaveCSS('opacity', '0')
    await section('Appearance').getByRole('spinbutton', { name: 'Opacity' }).hover()
    const drawn = { opacity: '1', width: '20px', height: '20px' }
    for (const [style, value] of Object.entries(drawn))
      await expect(button()).toHaveCSS(style, value)
    await button().hover()
    await expect(button()).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  })

  test('opens the picker beside the panel, on its left, as Figma does', async () => {
    await button().click()
    await expect(picker()).toHaveAttribute('data-side', 'left')
    await expect(picker()).toBeVisible()
    const { x, width } = await bounds(picker())
    expect(x + width).toBeLessThanOrEqual((await bounds(button())).x)
    await bench().page.keyboard.press('Escape')
    await expect(picker()).toBeHidden()
  })

  test('keeps the whole picker on screen near the bottom of the window', async () => {
    const { page } = bench()
    const full = expectDefined(page.viewportSize(), 'viewport')
    const trigger = await bounds(button())
    const short = Math.ceil(trigger.y + trigger.height) + 24
    await page.setViewportSize({ ...full, height: short })
    try {
      await button().click()
      await expect(picker()).toBeVisible()
      const { y, height } = await bounds(picker())
      expect(y).toBeGreaterThanOrEqual(0)
      expect(y + height).toBeLessThanOrEqual(short)
      await page.keyboard.press('Escape')
    } finally {
      await page.setViewportSize(full)
    }
  })
})

test('paint fields retain editable color and opacity widths', async () => {
  await freshRectangle()
  await expect(firstFill().locator('[data-slot="paint-field"]')).toHaveCSS('height', '28px')
  const color = await bounds(firstFill().getByRole('textbox', { name: 'Fill' }))
  const opacity = await bounds(firstFill().getByRole('spinbutton', { name: 'Opacity' }))
  expect([color.width >= 42, opacity.width >= 40]).toEqual([true, true])
})

test('property fields show only the most specific tooltip', async () => {
  await freshRectangle()
  const only = async (text: string) => {
    await expect(tooltips()).toHaveText(text)
    await expect(tooltips()).toHaveCount(1)
  }
  const overLabel = { position: { x: 40, y: 12 } }
  const variable = field('width').getByRole('button', { name: 'Apply variable' })

  await field('width').hover(overLabel)
  await only('Width')
  await variable.hover()
  await only('Apply variable')
  // The keyboard shows it too.
  await bench().page.mouse.move(500, 400)
  await variable.focus()
  await only('Apply variable')
  await field('height').hover(overLabel)
  await only('Height')
})

test('NumberField drag changes X position', async () => {
  await freshRectangle(100, 100)
  const [from] = await bench().selection('x')
  await bench().canvas.dragNumberField(field('x'), 50)
  expect(await bench().selection('x')).not.toEqual([from])
  bench().canvas.assertNoErrors()
})

test('corner radius uniform sets cornerRadius', async () => {
  await freshRectangle()
  await field('cornerRadius').click()
  await bench().type(field('cornerRadius').getByRole('spinbutton', { name: 'Radius' }), '12')
  expect(await bench().selection('cornerRadius')).toEqual([12])
})

test('independent corners toggle shows four corner inputs', async () => {
  await section('Appearance').getByRole('button', { name: 'Independent corner radii' }).click()
  for (const corner of ['topLeft', 'topRight', 'bottomRight', 'bottomLeft'])
    await expect(field(`${corner}Radius`)).toBeVisible()
  bench().canvas.assertNoErrors()
})

test('fill gradient switch changes fill type', async () => {
  await freshRectangle(300, 300)
  await expect(section('Fill')).toBeVisible()
  await swatch().click()
  const fills = await press(bench().page.getByTestId('fill-picker-tab-gradient'), 'fills')
  expect(fills[0]?.type).toBe('GRADIENT_LINEAR')
  await swatch().click()
  bench().canvas.assertNoErrors()
})

test.describe('a fill and its variable', () => {
  test.beforeEach(() => freshRectangle())
  test.afterEach(() => bench().canvas.assertNoErrors())

  test('variable bind badge appears on fill', async () => {
    const variable = await addVariable('brand-red')
    await bench().ask(({ editor, with: id }) => {
      for (const layer of editor.state.selectedIds)
        editor.graph.bindVariable(layer, 'fills/0/color', id)
      editor.state.sceneVersion++
    }, variable)
    await expect(firstFill().getByText('brand-red')).toBeVisible()
  })

  test('fill color can bind an existing variable', async () => {
    const variable = await addVariable('test-brand-red')
    const badge = firstFill().getByText('test-brand-red')
    await firstFill().getByLabel('Apply variable').click()
    await bench().page.getByText('test-brand-red', { exact: true }).click()
    await expect(badge).toBeVisible()
    const shown = swatch().locator('[data-slot="swatch"] > span')
    await expect(shown).toHaveCSS('background-color', 'rgb(255, 0, 0)')

    // A color of its own takes the fill off the variable, in one step.
    await swatch().click()
    await bench().page.getByTestId('color-format-select').click()
    await bench().page.getByRole('option', { name: 'RGB' }).click()
    const red = bench().page.getByRole('spinbutton', { name: 'Red' })
    await expect(red).toHaveValue('255')
    await bench().type(red, '0')
    await swatch().click()
    await expect(bench().page.locator('[data-picker-content]')).toHaveCount(0)
    await expect(badge).toHaveCount(0)
    expect(await bench().lastEdit()).toBe('Change fill color')
    expect((await fillPaint()).binding).toBeUndefined()

    await bench().canvas.undo()
    expect(await bench().lastEdit()).toBe('Bind variable')
    expect((await fillPaint()).binding).toBe(variable)
    await expect(badge).toBeVisible()
  })

  test('bound fill picker opens non-destructively, and Escape keeps an edit that undo rolls back', async () => {
    const { canvas, page } = bench()
    const badge = firstFill().getByText('rollback-brand')
    // Bound as the editor binds, so the fill already shows the variable's color.
    await bench().ask(
      ({ editor, with: id }) => {
        for (const layer of editor.state.selectedIds)
          editor.bindVariable(layer, 'fills/0/color', id)
      },
      await addVariable('rollback-brand')
    )
    await canvas.waitForRender()
    const bound = await fillPaint()

    await swatch().click()
    await expect(badge).toBeVisible()
    expect(await fillPaint()).toEqual(bound)

    // Escape closes the picker and keeps the edit, as in Figma; the edit left the variable.
    const area = await bounds(page.locator('.cursor-crosshair').first())
    await page.mouse.click(area.x + area.width - 8, area.y + 8)
    await page.keyboard.press('Escape')
    await expect.poll(async () => (await fillPaint()).binding).toBeUndefined()
    expect((await fillPaint()).color).not.toEqual(bound.color)
    await expect(page.locator('[data-picker-content]')).toHaveCount(0)

    await canvas.undo()
    expect(await fillPaint()).toEqual(bound)
    await expect(badge).toBeVisible()
  })

  test('fill color can create and bind a variable', async () => {
    const offer = /^Make #?[0-9A-F]{6} a color variable$/
    await bench().extractVariable(firstFill(), offer, 'Surface/default')
    await expect(firstFill().getByText('Surface/default')).toBeVisible()
    expect(await bench().boundName('fills/0/color')).toBe('Surface/default')
  })
})

test('width can create, bind, and detach a number variable', async () => {
  await freshRectangle()
  const badge = field('width').getByText('Card/width')
  await bench().extractVariable(field('width'), 'Make 80 a number variable', 'Card/width')
  await expect(badge).toBeVisible()
  expect(await bench().boundName('width')).toBe('Card/width')

  await field('width').focus()
  await bench().type(field('width').getByRole('spinbutton'), '120')
  await expect(badge).toHaveCount(0)
  expect(await bench().selection('width')).toEqual([120])
  expect(await bench().boundName('width')).toBeNull()
  bench().canvas.assertNoErrors()
})

test('bound NumberField detach edit is one undo step', async () => {
  await freshRectangle()
  const { canvas, page } = bench()
  const radius = field('cornerRadius')
  const input = radius.getByRole('spinbutton', { name: 'Radius' })
  const state = async () => [
    (await bench().selection('cornerRadius'))[0],
    await bench().boundName('cornerRadius')
  ]
  const free = [0, null]
  const bound = [0, 'Radius/default']
  const startEditing = () => radius.click({ position: { x: 40, y: 13 } })

  await bench().extractVariable(radius, 'Make 0 a number variable', 'Radius/default')
  await expect(radius.getByText('Radius/default')).toBeVisible()

  // Passing through the field is no edit: undo still takes back the binding.
  await startEditing()
  await input.press('Tab')
  expect(await state()).toEqual(bound)
  await canvas.undo()
  expect(await state()).toEqual(free)
  await canvas.redo()
  expect(await state()).toEqual(bound)

  // Neither is looking through the variables, nor a value given up.
  await radius.getByLabel('Apply variable').click()
  const search = page
    .getByRole('dialog', { name: 'Apply variable' })
    .getByRole('textbox', { name: 'Search…', exact: true })
  await expect(search).toBeVisible()
  await search.press('Escape')
  expect(await state()).toEqual(bound)
  await startEditing()
  await bench().type(input, '12', 'Escape')
  expect(await state()).toEqual(bound)

  await startEditing()
  await bench().type(input, '24')
  expect(await state()).toEqual([24, null])
  await canvas.undo()
  expect(await state()).toEqual(bound)
  canvas.assertNoErrors()
})

test('alignment buttons align nodes to same X', async () => {
  const { canvas } = bench()
  await freshRectangle(50)
  await canvas.drawRect(250, 200, 60, 60)
  await canvas.selectAll()
  await section('Position').getByRole('button', { name: 'Align left' }).click()
  await canvas.waitForRender()
  const lefts = await bench().selection('x')
  expect(lefts).toHaveLength(2)
  expect(new Set(lefts).size).toBe(1)
  canvas.assertNoErrors()
})

test('flip horizontal sets flipX', async () => {
  await freshRectangle()
  const flip = section('Position').getByRole('button', { name: 'Flip horizontal' })
  expect(await press(flip, 'flipX')).toBe(true)
  bench().canvas.assertNoErrors()
})

test('clip content checkbox toggles clipsContent', async () => {
  const { canvas, page } = bench()
  await canvas.clearCanvas()
  await canvas.selectTool('frame')
  await canvas.drag(100, 100, 300, 300)
  await canvas.waitForRender()
  // The checkbox shows in a frame with auto layout.
  await canvas.pressKey('Shift+a')
  await canvas.waitForRender()
  const [clipped] = await bench().selection('clipsContent')
  expect(await press(page.getByTestId('clip-content-checkbox'), 'clipsContent')).toBe(!clipped)
  canvas.assertNoErrors()
})
