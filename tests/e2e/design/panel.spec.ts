import { expect, test, type Locator } from '@playwright/test'

import { expectInViewport } from '#tests/e2e/fixtures'
import { DesignPanel } from '#tests/helpers/editor/design-panel'
import { place } from '#tests/helpers/editor/layout'
import { boxOf, useEditor } from '#tests/helpers/editor/session'

const editor = useEditor('/')
const panel = new DesignPanel(editor)

const RED = { r: 1, g: 0, b: 0 }
const WHITE = { r: 1, g: 1, b: 1 }

function drawCard() {
  return editor.draw('r', 100, 100, 120, 80)
}

/** Whether a value can be read whole: nothing of it is cut by its field. */
function readsWhole(field: Locator) {
  return field.evaluate((input) => input.scrollWidth <= input.clientWidth)
}

/** Types a hex right after one click on it, as if the click had selected all of it. */
async function typeHex(hex: string) {
  await panel.hex('fills').click()
  await editor.page.keyboard.type(hex)
  await editor.press('Enter')
}

test('a drawn rectangle is named and measured in the panel', async () => {
  await drawCard()

  const single = panel.about('single')
  await expect(single.getByRole('img', { name: 'RECTANGLE' })).toBeVisible()
  await expect(single.getByRole('heading', { name: 'Rectangle' })).toBeVisible()
  await panel.expectNumbers({ 'X Axis': 100, 'Y Axis': 100, Width: 120, Height: 80 })
  await expect(panel.section('Position').getByRole('spinbutton')).toHaveCount(3)
  await expect(single).toHaveScreenshot('design-panel-position-appearance.png')
})

test('a fill shows its color in full, and takes one from the picker or the keyboard', async () => {
  const card = await drawCard()
  const swatch = panel.section('Fill').getByTestId('fill-picker-swatch')
  await expect(swatch).toBeVisible()
  await expect(panel.remove('fills')).toBeVisible()
  expect(await readsWhole(panel.hex('fills'))).toBe(true)

  await swatch.click()
  const area = editor.page.locator('[aria-roledescription="Color picker"]')
  await expect(area).toBeVisible()
  const { width } = await boxOf(area)
  // The top right corner of the area is the strongest shade of its hue.
  await area.click({ position: { x: width - 10, y: 10 } })
  await expect
    .poll(async () => (await editor.selected()).fills[0].color)
    .not.toEqual(card.fills[0].color)
  await swatch.click()
  await expect(area).toHaveCount(0)

  await typeHex('FF0000')
  await expect(panel.hex('fills')).toHaveValue('FF0000')
  expect((await editor.selected()).fills[0].color).toMatchObject(RED)
})

test('a second fill joins the first', async () => {
  await drawCard()
  await panel.add('fills')
  await expect(panel.rows('fills')).toHaveCount(2)
  expect((await editor.selected()).fills).toHaveLength(2)
})

test('a new stroke contrasts with the page: dark on a light one, white on a dark one', async () => {
  await drawCard()
  await panel.add('strokes')
  await expect(panel.remove('strokes')).toBeVisible()
  expect(await readsWhole(panel.hex('strokes'))).toBe(true)
  const { strokes } = await editor.selected()
  expect(strokes).toHaveLength(1)
  expect(strokes[0].color).not.toMatchObject(WHITE)

  await panel.remove('strokes').click()
  await expect(panel.rows('strokes')).toHaveCount(0)
  const light = await editor.page.evaluate(() => {
    const store = window.kalka?.getStore?.()
    if (!store) throw new Error('No open document')
    const before = { ...store.state.pageColor }
    store.setPageColor({ r: 0.12, g: 0.12, b: 0.12, a: 1 })
    return before
  })
  await panel.add('strokes')
  expect((await editor.selected()).strokes[0].color).toMatchObject(WHITE)
  await editor.page.evaluate((color) => window.kalka?.getStore?.()?.setPageColor(color), light)
})

test('an effect opens its settings, and can be removed without pointing at it', async () => {
  await drawCard()
  const effect = await panel.add('effects')
  expect((await editor.selected()).effects).toHaveLength(1)

  const expand = effect.locator('[data-property="effect-expand"]')
  const settings = editor.page.locator('[data-slot="effect-settings"]')
  await expect(expand).toHaveAttribute('aria-expanded', 'false')
  await expect(settings).toHaveCount(0)
  await expand.click()
  await expect(expand).toHaveAttribute('aria-expanded', 'true')
  await expect(settings).toBeVisible()

  await editor.page.getByRole('tab', { name: 'Layers' }).focus()
  await editor.page.mouse.move(0, 0)
  const remove = panel.remove('effects')
  await expect(remove).toHaveCSS('opacity', '1')
  await remove.click()
  await expect(effect).toHaveCount(0)
  expect((await editor.selected()).effects).toEqual([])
})

test('paint, effect and export rows line up', async () => {
  await drawCard()
  await typeHex('FF0000')
  const effect = await panel.add('effects')
  await effect.locator('[data-property="effect-expand"]').click()
  await panel.add('strokes')
  await panel.section('Export').getByRole('button', { name: 'Add export' }).click()
  await editor.page.mouse.move(0, 0)
  await expect(panel.about('single')).toHaveScreenshot('design-panel-paint-effects-export.png')
})

test('one blend mode goes to every selected layer, as a single step of the history', async () => {
  await drawCard()
  await panel.choose(panel.blendMode, 'Screen')
  await expect.poll(async () => (await editor.selected()).blendMode).toBe('SCREEN')
  await editor.draw('r', 300, 100, 60, 60)
  await editor.draw('r', 400, 100, 60, 60)
  const modes = async () => (await editor.layers()).map(({ blendMode }) => blendMode)
  const before = await modes()
  expect(before).toHaveLength(3)

  await editor.press('Mod+a')
  await panel.choose(panel.blendMode, 'Multiply')
  const multiplied = ['MULTIPLY', 'MULTIPLY', 'MULTIPLY']
  await expect.poll(modes).toEqual(multiplied)
  await editor.canvas.undo()
  expect(await modes()).toEqual(before)
  await editor.canvas.redo()
  expect(await modes()).toEqual(multiplied)
})

test('Mask turns a layer into a mask with a type of its own, and back', async () => {
  await drawCard()
  const toggleMask = async () => {
    await editor.page.getByTestId('layer-more').click()
    await editor.page.getByTestId('selection-toggle-mask').click()
  }
  const mask = panel.section('Mask')
  await expect(mask).toHaveCount(0)

  await toggleMask()
  await expect(mask).toBeVisible()
  expect((await editor.selected()).isMask).toBe(true)
  await panel.choose(mask.getByRole('combobox', { name: 'Mask type' }), 'Luminance')
  await expect.poll(async () => (await editor.selected()).maskType).toBe('LUMINANCE')

  await toggleMask()
  await expect(mask).toHaveCount(0)
  expect((await editor.selected()).isMask).toBe(false)
})

test('masking two layers wraps them in a Mask group, the bottom one as the mask', async () => {
  const { Circle, Photo } = await editor.arrange([
    { type: 'ELLIPSE', name: 'Circle', ...place(600, 300, 80, 80) },
    { type: 'RECTANGLE', name: 'Photo', ...place(620, 320, 80, 80) }
  ])
  await editor.select(Circle, Photo)
  await editor.page.getByTestId('selection-toggle-mask').click()

  await expect.poll(editor.layers).toHaveLength(1)
  const [group] = await editor.layers()
  expect(group).toMatchObject({ type: 'GROUP', name: 'Mask group', childIds: [Circle, Photo] })
  expect((await editor.layer(Circle)).isMask).toBe(true)
  expect((await editor.layer(Photo)).isMask).toBe(false)
  await expect(
    editor.page.getByTestId('layers-item').filter({ hasText: 'Mask group' })
  ).toBeVisible()

  await editor.canvas.undo()
  const restored = await editor.layers()
  expect(restored.map(({ id }) => id)).toEqual([Circle, Photo])
  expect(restored.map(({ isMask }) => isMask)).toEqual([false, false])
})

test('the eye of Appearance hides the layer and shows it again', async () => {
  await drawCard()
  const eye = panel.section('Appearance').getByRole('button', { name: 'Toggle visibility' })
  const visible = async () => (await editor.selected()).visible
  expect(await visible()).toBe(true)
  await eye.click()
  await expect.poll(visible).toBe(false)
  await eye.click()
  await expect.poll(visible).toBe(true)
})

for (const list of ['fills', 'strokes', 'effects'] as const) {
  test(`the eye of ${list} answers every click, and each one can be undone`, async () => {
    await drawCard()
    if (list !== 'fills') await panel.add(list)
    const eye = panel.eye(list)
    /** The eye and the document must agree. */
    const expectShown = async (shown: boolean) => {
      await expect(eye).toHaveAttribute('aria-pressed', String(shown))
      expect((await editor.selected())[list][0].visible).toBe(shown)
    }

    await expectShown(true)
    await eye.click()
    await expectShown(false)
    await eye.click()
    await expectShown(true)
    await editor.canvas.undo()
    await expectShown(false)
    await editor.canvas.redo()
    await expectShown(true)
  })
}

test('Escape leaves the panel to the page', async () => {
  await drawCard()
  await expect(panel.about('single')).toBeVisible()
  await editor.press('Escape')
  await expect(panel.about('empty')).toBeVisible()
  await expect(panel.about('single')).toHaveCount(0)
})

test('several layers are counted together and offer the boolean operations', async () => {
  await editor.draw('r', 300, 100, 60, 60)
  await editor.draw('r', 400, 100, 60, 60)
  await editor.press('Mod+a')
  await expect(panel.about('multi').getByRole('heading', { name: '2 layers' })).toBeVisible()

  const trigger = editor.page.getByTestId('boolean-operations-trigger')
  const tooltip = editor.page.getByRole('tooltip').filter({ hasText: 'Boolean operations' })
  await trigger.hover()
  await expect(tooltip).toBeVisible()
  await trigger.click()
  await expect(tooltip).toHaveCount(0)

  const operation = (name: string) => editor.page.getByTestId(`boolean-operation-${name}`)
  for (const name of ['Union', 'Subtract', 'Intersect', 'Exclude']) {
    await expect(operation(`boolean${name}`)).toBeVisible()
  }
  await expect(operation('flatten')).toBeVisible()
  await expectInViewport(editor.page, operation('booleanUnion'))
})
