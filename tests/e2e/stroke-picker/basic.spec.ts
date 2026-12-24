import { expect, test, useEditorSetup } from '#tests/e2e/fixtures'
import { waitForDemo } from '#tests/helpers/demo'
import { editorStore } from '#tests/helpers/editor/store'
import { drawPainted, PaintPicker, selectDemoCard } from '#tests/helpers/paint-picker'

const editor = useEditorSetup()

/** Opens the picker of a new rectangle's stroke. */
async function strokePicker() {
  await drawPainted(editor.canvas, { stroke: true })
  return new PaintPicker(editor.canvas, 'strokes')
}

test('stroke picker updates stroke color on a rectangle', async () => {
  const picker = await strokePicker()
  await picker.open()
  await picker.expectNewColor(() => picker.pick('hue', 0.7))
})

test('stroke picker alpha slider updates stroke opacity and alpha', async () => {
  const picker = await strokePicker()
  await picker.open()
  await picker.pick('alpha', 0.25)
  const { opacity, color } = await picker.paint()
  expect(opacity).toBeCloseTo(0.25, 1)
  expect(color.a).toBeCloseTo(opacity, 3)
})

test('bound stroke picker is non-destructive, keeps an edit on Escape, and detaches in one undo step', async () => {
  const picker = await strokePicker()
  const store = await editorStore(editor.page)
  const red = { r: 0.9, g: 0.1, b: 0.2, a: 1 }
  const variable = await store.evaluate((document, value) => {
    const { graph, state } = document
    const { id: collection } = graph.createCollection('Colors')
    const { id } = graph.createVariable('stroke-brand', 'COLOR', collection, value)
    const [layer] = state.selectedIds
    document.bindVariable(layer, 'strokes/0/color', id)
    state.sceneVersion++
    return id
  }, red)
  await editor.canvas.waitForRender()

  const binding = () =>
    store.evaluate(({ graph, state }) => {
      const [layer] = state.selectedIds
      return graph.getNode(layer)?.boundVariables['strokes/0/color']
    })
  const expectBound = async () => {
    expect({ ...(await picker.rgb()), a: 1 }).toEqual(red)
    expect(await binding()).toBe(variable)
  }
  const expectDetached = async () => {
    expect({ ...(await picker.rgb()), a: 1 }).not.toEqual(red)
    expect(await binding()).toBeUndefined()
    await expect(picker.popover).toHaveCount(0)
  }

  await expectBound()
  await picker.open()
  await expectBound()

  // Escape closes the picker and keeps the edit, as in Figma.
  await picker.pick('hue', 0.55)
  await editor.page.keyboard.press('Escape')
  await editor.canvas.waitForRender()
  await expectDetached()
  await editor.canvas.undo()
  await expectBound()

  // So does a click on the swatch.
  await picker.open()
  await picker.pick('hue', 0.75)
  await picker.swatch.click()
  await editor.canvas.waitForRender()
  await expectDetached()
  await editor.canvas.undo()
  await expectBound()
})

test('stroke picker hsb saturation and brightness sliders update stroke color on demo card', async () => {
  // What the tests before drew would come back as unsaved work to recover, over the demo.
  await (await editorStore(editor.page)).evaluate((document) => document.discardRecovery())
  await editor.page.goto('/demo?fixture')
  await editor.canvas.waitForInit()
  await waitForDemo(editor.page)
  const color = { r: 0.9, g: 0.9, b: 0.92, a: 1 }
  await selectDemoCard(editor.canvas, [
    { type: 'SOLID', color, opacity: 1, visible: true, weight: 1, align: 'INSIDE' }
  ])

  const picker = new PaintPicker(editor.canvas, 'strokes')
  await picker.open()
  await picker.chooseFormat('HSB')
  await picker.expectNewColor(() => picker.pick('hsb-s', 0.6))
  await picker.expectNewColor(() => picker.pick('hsb-b', 0.2))
})
