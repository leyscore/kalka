import { expect, test } from '@playwright/test'

import { box, evenPadding, place } from '#tests/helpers/editor/layout'
import { useEditor, type LayerPlan } from '#tests/helpers/editor/session'
import { propertyField, propertySection } from '#tests/helpers/properties'

const editor = useEditor('/')

/** The panel section of a frame that lays its layers out. */
const flow = () => propertySection(editor.page, 'Auto layout')

/** Puts two 60 px tiles in an auto layout frame, selects it, and returns reads of both. */
async function layOut(fields: Partial<LayerPlan>) {
  const { Stack, One } = await editor.arrange([
    {
      type: 'FRAME',
      name: 'Stack',
      ...place(100, 100, 240, 200),
      layoutMode: 'VERTICAL',
      itemSpacing: 12,
      ...evenPadding(10),
      ...fields,
      holds: [box('One', 60, 60), box('Two', 60, 60)]
    }
  ])
  await editor.select(Stack)
  return { stack: () => editor.layer(Stack), childId: One }
}

async function choose(field: 'width' | 'height', option: string) {
  await propertyField(editor.page, field).getByRole('combobox').first().click()
  await editor.page.getByRole('option', { name: option }).click()
}

/** Types a size in the panel, then ends with the key: Enter keeps it, Escape drops it. */
async function typeSize(field: 'width' | 'height', value: number, end: 'Enter' | 'Escape') {
  const control = propertyField(editor.page, field)
  await control.focus()
  await control.getByRole('spinbutton').fill(String(value))
  await control.getByRole('spinbutton').press(end)
  await editor.canvas.waitForRender()
}

test('Shift+A wraps selection in auto-layout frame', async () => {
  const left = await editor.draw('r', 100, 100, 60, 60)
  const right = await editor.draw('r', 220, 100, 60, 60)
  await editor.press('Mod+a', 'Shift+A')

  await expect.poll(async () => (await editor.selected()).type).toBe('FRAME')
  const frame = await editor.selected()
  expect(frame.layoutMode).toBe('HORIZONTAL')
  expect(frame.childIds).toEqual([left.id, right.id])
  await expect(flow()).toBeVisible()
  await expect(propertySection(editor.page, 'Layout')).toHaveCount(0)
})

test('direction controls switch between vertical grid and horizontal layout', async () => {
  const { stack } = await layOut({ layoutMode: 'HORIZONTAL' })
  for (const [button, mode] of [
    ['Vertical layout', 'VERTICAL'],
    ['Grid layout', 'GRID'],
    ['Horizontal layout', 'HORIZONTAL']
  ]) {
    await flow().getByRole('button', { name: button }).click()
    await expect.poll(async () => (await stack()).layoutMode).toBe(mode)
  }
})

test('gap NumberField sets itemSpacing', async () => {
  const { stack } = await layOut({ itemSpacing: 12 })
  await editor.canvas.dragNumberField(editor.page.getByTestId('layout-gap-input'), 40)
  await expect.poll(async () => (await stack()).itemSpacing).toBeGreaterThan(17)
})

test('gap menu sets auto space-between alignment', async () => {
  const { stack } = await layOut({ itemSpacing: 12 })
  const cells = editor.page.getByTestId('layout-alignment-grid').getByRole('button')
  for (const [option, align] of [
    ['Auto (space between)', 'SPACE_BETWEEN'],
    ['12', 'MIN']
  ]) {
    await editor.page.getByTestId('layout-gap-menu').click()
    await editor.page.getByRole('option', { name: option }).click()
    await expect.poll(async () => (await stack()).primaryAxisAlign).toBe(align)
    await expect(cells).toHaveCount(9)
  }
  expect((await stack()).itemSpacing).toBe(12)
})

test('wrap mode exposes cross-axis gap control', async () => {
  const { stack } = await layOut({ layoutMode: 'HORIZONTAL' })
  const crossGap = editor.page.getByTestId('layout-cross-gap-input')
  await expect(crossGap).toHaveCount(0)
  await flow().getByRole('button', { name: 'Wrap layout' }).click()
  await expect.poll(async () => (await stack()).layoutWrap).toBe('WRAP')

  const { counterAxisSpacing } = await stack()
  await editor.canvas.dragNumberField(crossGap, 40)
  await expect
    .poll(async () => (await stack()).counterAxisSpacing)
    .toBeGreaterThan(counterAxisSpacing + 5)
})

test('padding controls set horizontal and vertical padding pairs', async () => {
  const { stack } = await layOut({})
  for (const [pair, value] of [
    ['horizontal', '24'],
    ['vertical', '16']
  ]) {
    const field = editor.page.getByTestId(`layout-${pair}-padding-input`)
    await field.click()
    await field.getByRole('spinbutton').fill(value)
    await field.getByRole('spinbutton').press('Enter')
  }
  await expect
    .poll(stack)
    .toMatchObject({ paddingTop: 16, paddingRight: 24, paddingBottom: 16, paddingLeft: 24 })
})

test('size dropdown adds and removes min width', async () => {
  const { stack } = await layOut({})
  const minimum = flow().locator('[data-property="minWidth"]')

  await choose('width', 'Add min width')
  await expect(minimum).toBeVisible()
  const limited = await stack()
  expect(limited.minWidth).toBe(Math.round(limited.width))

  await choose('width', 'Remove min width')
  await expect(minimum).toHaveCount(0)
  expect((await stack()).minWidth).toBeNull()
})

test('editing a Hug width switches to Fixed in one reversible interaction', async () => {
  const { stack } = await layOut({ counterAxisSizing: 'FIXED' })
  await choose('width', 'Hug')
  await expect.poll(async () => (await stack()).counterAxisSizing).toBe('HUG')
  const { width } = await stack()
  // Two 60 px tiles in a column, with 10 px of padding on both sides.
  expect(width).toBeCloseTo(80)
  const hugging = { counterAxisSizing: 'HUG', width }

  // Entering the field changes nothing, and neither does a value given up.
  await propertyField(editor.page, 'width').focus()
  await propertyField(editor.page, 'width').getByRole('spinbutton').press('Escape')
  expect(await stack()).toMatchObject(hugging)
  await typeSize('width', width + 40, 'Escape')
  expect(await stack()).toMatchObject(hugging)

  await typeSize('width', width + 40, 'Enter')
  expect(await stack()).toMatchObject({ counterAxisSizing: 'FIXED', width: width + 40 })
  await editor.press('Mod+z')
  await expect.poll(stack).toMatchObject(hugging)
})

// Fill is kept on the child: it grows along a column and stretches across a row.
for (const [layoutMode, filling, fixed] of [
  ['VERTICAL', { layoutGrow: 1 }, { layoutGrow: 0 }],
  ['HORIZONTAL', { layoutAlignSelf: 'STRETCH' }, { layoutAlignSelf: 'AUTO' }]
] as const) {
  test(`editing a Fill height switches to Fixed in one undo step, ${layoutMode}`, async () => {
    const { childId } = await layOut({ layoutMode })
    const child = () => editor.layer(childId)
    await editor.select(childId)
    await choose('height', 'Fill')
    await expect.poll(child).toMatchObject(filling)
    const { height } = await child()
    expect(height).toBeGreaterThan(60)

    await typeSize('height', Math.round(height + 30), 'Enter')
    expect(await child()).toMatchObject({ ...fixed, height: Math.round(height + 30) })
    await editor.press('Mod+z')
    await expect.poll(child).toMatchObject({ ...filling, height })
  })
}

test('alignment grid center sets CENTER alignment', async () => {
  const { stack } = await layOut({})
  const center = editor.page.getByTestId('layout-alignment-grid').getByRole('button').nth(4)
  await center.click()
  await expect(center).toHaveAttribute('data-active', 'true')
  expect(await stack()).toMatchObject({ primaryAxisAlign: 'CENTER', counterAxisAlign: 'CENTER' })
})

test('Freeform disables auto layout and a flow option restores it', async () => {
  const { stack } = await layOut({})
  await flow().getByRole('button', { name: 'Freeform' }).click()

  await expect.poll(async () => (await stack()).layoutMode).toBe('NONE')
  const free = propertySection(editor.page, 'Layout')
  await expect(flow()).toHaveCount(0)
  await expect(free.getByText('Flow', { exact: true })).toBeVisible()
  await expect(free.getByRole('checkbox', { name: 'Clip content' })).toBeVisible()
  const isPressed = (name: string, state: 'on' | 'off') =>
    expect(editor.page.getByRole('button', { name })).toHaveAttribute('data-state', state)
  await isPressed('Add auto layout', 'off')
  await isPressed('Freeform', 'on')

  await free.getByRole('button', { name: 'Vertical layout' }).click()
  await expect.poll(async () => (await stack()).layoutMode).toBe('VERTICAL')
  await expect(free).toHaveCount(0)
  await expect(flow()).toBeVisible()
  await isPressed('Remove auto layout', 'on')
})
