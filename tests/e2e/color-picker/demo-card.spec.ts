import { expect, test, useEditorSetup } from '#tests/e2e/fixtures'
import { waitForDemo } from '#tests/helpers/demo'
import { PaintPicker, selectDemoCard } from '#tests/helpers/paint-picker'

// A component of a real design, whose fill comes from a variable, changes like any other layer.

const editor = useEditorSetup('/demo?fixture')
let picker: PaintPicker

test.beforeEach(async () => {
  await waitForDemo(editor.page)
  await selectDemoCard(editor.canvas)
  picker = new PaintPicker(editor.canvas, 'fills')
  await picker.open()
  await expect(picker.kind('solid')).toBeVisible()
})

test.afterEach(() => editor.page.keyboard.press('Escape'))

test('demo card fill changes through color picker', async () => {
  await picker.expectNewColor(() => picker.drag('hue', 0.7))
})

test('demo card fill changes from hsb saturation and brightness sliders', async () => {
  await picker.chooseFormat('HSB')
  await picker.expectNewColor(() => picker.drag('hsb-s', 0.5))
  await picker.expectNewColor(() => picker.drag('hsb-b', 0.25))
})
