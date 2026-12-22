import { parseOkHCLPayload } from '@kalka/scene-graph/color'

import { expect, test, useEditorSetup } from '#tests/e2e/fixtures'
import { editorStore } from '#tests/helpers/editor/store'
import {
  drawPainted,
  PaintPicker,
  type ColorChannel,
  type ColorFormat
} from '#tests/helpers/paint-picker'

const editor = useEditorSetup()
let picker: PaintPicker

test.beforeEach(async () => {
  await drawPainted(editor.canvas)
  picker = new PaintPicker(editor.canvas, 'fills')
  await picker.open()
})

/** The OkHCL values a person picked, which the layer keeps beside the color they make. */
async function pickedOkHCL() {
  const store = await editorStore(editor.page)
  const saved = await store.evaluate(({ graph, state }) => {
    const [id] = state.selectedIds
    const data = graph.getNode(id)?.pluginData ?? []
    return data.find(({ pluginId, key }) => pluginId === 'kalka' && key === 'okhcl')?.value
  })
  const payload = saved === undefined ? null : parseOkHCLPayload(saved)
  if (payload?.kind !== 'fill' || payload.index !== 0) throw new Error('No OkHCL fill is saved')
  return payload.color
}

test('rgb hue slider updates selected fill color', async () => {
  await picker.expectNewColor(() => picker.pick('hue', 0.65))
})

test('the picker opens on the hex code, which takes a color and leaves the rest alone', async () => {
  const hex = editor.page.getByTestId('color-hex')
  await hex.fill('#ff0000')
  await hex.press('Enter')
  await expect.poll(() => picker.rgb()).toEqual({ r: 1, g: 0, b: 0 })

  await hex.fill('rouge')
  await hex.press('Tab')
  await expect(hex).toHaveValue('FF0000')
  expect(await picker.rgb()).toEqual({ r: 1, g: 0, b: 0 })
})

test('rgb alpha slider updates fill opacity and alpha', async () => {
  await picker.pick('alpha', 0.3)
  const { opacity, color } = await picker.paint()
  expect(opacity).toBeCloseTo(0.3, 1)
  expect(color.a).toBeCloseTo(opacity, 3)
})

const SLIDERS: Array<[ColorFormat, ColorChannel, share: number]> = [
  ['HSL', 'hsl-s', 0.2],
  ['HSL', 'hsl-l', 0.8],
  ['HSB', 'hsb-s', 0.75],
  ['HSB', 'hsb-b', 0.9]
]

test('each channel of a format changes the color on its own', async () => {
  // A new layer is grey, whose hue alone would leave nothing to see.
  await picker.pick('hue', 0.65)
  for (const [format, channel, share] of SLIDERS) {
    await picker.chooseFormat(format)
    const before = await picker.rgb()
    await picker.pick(channel, share)
    expect(await picker.rgb()).not.toEqual(before)
  }
})

test('gradient stops support keyboard nudging and removal', async () => {
  await picker.kind('gradient').click()
  await expect(picker.kind('gradient')).toHaveAttribute('data-active', 'true')
  await editor.page.getByTestId('fill-picker-add-stop').click()
  const stops = editor.page.getByTestId('fill-picker-gradient-bar').getByRole('slider')
  await expect(stops).toHaveCount(3)

  const stop = stops.first()
  await expect(stop).toHaveAttribute('aria-valuenow', '0')
  await stop.press('ArrowRight')
  await expect(stop).toHaveAttribute('aria-valuenow', '1')
  await stop.press('Delete')
  await expect(stops).toHaveCount(2)
})

test('okhcl channels preserve intent metadata while updating the fill', async () => {
  await picker.chooseFormat('OkHCL')
  await picker.expectNewColor(() => picker.pick('okhcl-c', 0.6))
  const { c } = await pickedOkHCL()
  expect(c).toBeGreaterThan(0)

  await picker.pick('okhcl-l', 0.75)
  const picked = await pickedOkHCL()
  expect(picked.l).toBeCloseTo(0.75, 1)
  expect(picked.c).toBeCloseTo(c, 3)
})
