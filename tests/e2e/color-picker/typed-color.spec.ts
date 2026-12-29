import type { Locator } from '@playwright/test'

import { expect, test, useEditorSetup } from '#tests/e2e/fixtures'
import { DesignPanel } from '#tests/helpers/editor/design-panel'
import { EditorSession } from '#tests/helpers/editor/session'
import { drawPainted, PaintPicker } from '#tests/helpers/paint-picker'

const editor = useEditorSetup('/?test&no-rulers')
let panel: DesignPanel

test.beforeEach(async () => {
  await drawPainted(editor.canvas, { stroke: true })
  panel = new DesignPanel(new EditorSession(editor.page))
  await expect(panel.rows('strokes')).toHaveCount(1)
})

/** Types over a hex field as a person does, key by key, so a limit on its length shows. */
async function type(field: Locator, text: string) {
  await field.click()
  await field.press('ControlOrMeta+a')
  await field.press('Backspace')
  await field.pressSequentially(text)
  await field.press('Enter')
}

/** Types a name, something that is no color, and the same name again. */
async function expectNames(field: Locator) {
  await type(field, ' LightGoldenrodYellow ')
  await expect(field).toHaveValue('FAFAD2')
  for (const text of ['whitee', '12', '', 'transparent', 'lightgoldenrodyellow']) {
    await type(field, text)
    await expect(field).toHaveValue('FAFAD2')
  }
}

test('the Fill field takes a name, and what is no color leaves fill and history alone', async () => {
  const fill = new PaintPicker(editor.canvas, 'fills')
  const field = panel.hex('fills')
  await type(field, 'FF0000')
  await expect.poll(() => fill.rgb()).toEqual({ r: 1, g: 0, b: 0 })
  await type(field, 'white')
  await expect(field).toHaveValue('FFFFFF')
  await expect.poll(() => fill.rgb()).toEqual({ r: 1, g: 1, b: 1 })
  for (const text of ['whitee', '12', '', 'transparent', 'WHITE']) {
    await type(field, text)
    await expect(field).toHaveValue('FFFFFF')
  }
  expect(await fill.rgb()).toEqual({ r: 1, g: 1, b: 1 })

  // In a field, undo is about its text.
  await field.blur()
  await editor.canvas.undo()
  await expect(field).toHaveValue('FF0000')
})

test('the Stroke field takes names', async () => {
  await expectNames(panel.hex('strokes'))
})

test('the field of the picker takes names', async () => {
  await new PaintPicker(editor.canvas, 'fills').open()
  await expectNames(editor.page.getByTestId('color-hex'))
})

test('the color of an effect takes names', async () => {
  const effect = await panel.add('effects')
  const field = editor.page.getByTestId('color-hex-input')
  if (!(await field.isVisible())) await effect.getByRole('button').first().click()
  await expectNames(field)
})

test('the page and prototype backgrounds take names', async () => {
  await editor.canvas.clearCanvas()
  await expectNames(editor.page.getByRole('textbox', { name: 'Page background' }))
  await editor.page.getByRole('tab', { name: 'Prototype' }).click()
  await expectNames(panel.field('prototype-background').getByRole('textbox'))
  await editor.page.getByRole('tab', { name: 'Design' }).click()
})

test('a gradient stop takes a name, though another stop is selected', async () => {
  const fill = new PaintPicker(editor.canvas, 'fills')
  await fill.open()
  await fill.kind('gradient').click()
  const stops = async () => (await fill.paint()).gradientStops ?? []
  await expect.poll(async () => (await stops()).length).toBe(2)
  const [first, last] = await stops()

  // The list of stops has the text fields of the picker that come before its own.
  const field = fill.popover.getByRole('textbox').nth(1)
  await expectNames(field)
  const [firstNow, lastNow] = await stops()
  expect(firstNow).toEqual(first)
  expect(lastNow.color).toMatchObject({ r: 250 / 255, b: 210 / 255, a: last.color.a })
})

/** Sets a paint to 40% in its row, then types colors in the row or in the picker. */
async function expectOpacityKept(list: 'fills' | 'strokes', place: 'row' | 'picker') {
  const picker = new PaintPicker(editor.canvas, list)
  await type(panel.rows(list).first().getByRole('spinbutton').first(), '40')
  await expect.poll(async () => (await picker.paint()).opacity).toBe(0.4)

  if (place === 'picker') await picker.open()
  const field = place === 'picker' ? editor.page.getByTestId('color-hex') : panel.hex(list)
  await type(field, 'FFCC00')
  await expect(field).toHaveValue('FFCC00')
  await expect.poll(() => picker.rgb()).toEqual({ r: 1, g: 0.8, b: 0 })
  expect(await picker.paint()).toMatchObject({ opacity: 0.4, color: { a: 1 } })

  await type(field, 'RED')
  await expect(field).toHaveValue('FF0000')
  await expect.poll(() => picker.rgb()).toEqual({ r: 1, g: 0, b: 0 })
  expect(await picker.paint()).toMatchObject({ opacity: 0.4, color: { a: 1 } })
}

for (const list of ['fills', 'strokes'] as const) {
  for (const place of ['row', 'picker'] as const) {
    test(`a color typed in the ${place} of ${list} at 40% leaves them at 40%`, async () => {
      await expectOpacityKept(list, place)
    })
  }
}
