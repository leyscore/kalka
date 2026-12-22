import { expect, test, useEditorSetup } from '#tests/e2e/fixtures'
import { drawPainted, PaintPicker } from '#tests/helpers/paint-picker'

const editor = useEditorSetup()

/** Until the stroke panel opened the fill picker, a stroke could only ever be one flat color. */
test('a stroke can be made a gradient and taken back to solid', async () => {
  await drawPainted(editor.canvas, { stroke: true })
  const picker = new PaintPicker(editor.canvas, 'strokes')
  // Whatever paints it, the stroke keeps its place and its width.
  const line = { weight: 1, align: 'INSIDE' }
  expect(await picker.paint()).toMatchObject({ ...line, type: 'SOLID' })

  await picker.open()
  await picker.kind('gradient').click()
  await expect.poll(() => picker.paint()).toMatchObject({ ...line, type: 'GRADIENT_LINEAR' })
  const { gradientStops = [] } = await picker.paint()
  expect(gradientStops.length).toBeGreaterThan(1)

  // As for a fill, the stops stay for when the gradient is picked again.
  await picker.kind('solid').click()
  await expect.poll(() => picker.paint()).toMatchObject({ ...line, type: 'SOLID', gradientStops })
  editor.canvas.assertNoErrors()
})
