import { expect, test } from '@playwright/test'

import type { Behaviour } from '@kalka/scene-graph'
import { colorToCSS } from '@kalka/scene-graph/color'

import {
  placeInstance,
  PreviewDesk,
  variant,
  variantProperty
} from '#tests/helpers/editor/components'
import { place } from '#tests/helpers/editor/layout'
import { solidPaint } from '#tests/helpers/editor/paint'
import { boxOf, useEditor, type LayerPlan } from '#tests/helpers/editor/session'
import { textLayer } from '#tests/helpers/editor/text'

const editor = useEditor('/?test&no-rulers')
const preview = new PreviewDesk(editor)

const WHITE = solidPaint(1, 1, 1)

/** A switch drawn as its track, blue when on, with a white knob on one side. */
function switchVariant(state: 'On' | 'Off'): LayerPlan {
  const on = state === 'On'
  return variant(
    { State: state },
    {
      ...place(on ? 20 : 110, 20, 56, 32),
      cornerRadius: 16,
      fills: [on ? solidPaint(0.2, 0.6, 1) : solidPaint(0.8, 0.8, 0.85)],
      holds: [{ type: 'ELLIPSE', name: 'Knob', ...place(on ? 28 : 4, 4, 24, 24), fills: [WHITE] }]
    }
  )
}

/**
 * A Switch set with the Switch behaviour bound to its State, and an Off instance below it, on
 * the page or in a settings row. Returns the top-level layer that preview runs.
 */
async function setUpSwitch({ inRow = false, beside = [] as LayerPlan[] } = {}) {
  const row: LayerPlan = {
    type: 'FRAME',
    name: 'Row',
    ...place(120, 260, 200, 60),
    holds: beside
  }
  const ids = await editor.arrange([
    {
      type: 'COMPONENT_SET',
      name: 'Switch',
      ...place(120, 120, 200, 80),
      componentPropertyDefinitions: [variantProperty('State', ['On', 'Off'], 'Off')],
      holds: [switchVariant('On'), switchVariant('Off')]
    },
    ...(inRow ? [row] : [])
  ])
  const off = ids['State=Off']
  const instance = inRow
    ? await placeInstance(editor, off, { x: 12, y: 12 }, ids.Row)
    : await placeInstance(editor, off, { x: 120, y: 260 })

  await editor.select(ids.Switch)
  const section = await preview.addBehaviour(/Switch/)
  await section.getByRole('combobox', { name: 'Checked' }).click()
  await editor.page.getByRole('option', { name: 'State' }).click()
  await expect(section.getByText('Ready', { exact: true })).toBeVisible()
  return { off, instance, island: preview.island(inRow ? ids.Row : instance) }
}

test('a Switch behaviour flips in preview and leaves the document alone', async () => {
  const { off, instance, island } = await setUpSwitch()
  await preview.start()

  // It runs as Reka UI's Switch, drawn by the set's variants.
  const control = island.getByRole('switch')
  await expect(control).not.toBeChecked()
  await control.click()
  await expect(control).toBeChecked()
  await editor.page.mouse.move(4, 400)
  await expect(island).toHaveScreenshot('switch-island-on.png')
  await control.press('Space')
  await expect(control).not.toBeChecked()
  await control.click()
  await expect(control).toBeChecked()
  expect((await editor.layer(instance)).componentId).toBe(off)

  await preview.leave('Escape')
  // Editing again: the panels and their Preview button are back.
  await expect(editor.page.getByRole('button', { name: /^Preview/ })).toBeVisible()
})

test('a switch inside a frame, named after its variant, toggles both ways in preview', async () => {
  // Its layer path includes its name, which a variant switch used to rename to State=On.
  const { island } = await setUpSwitch({ inRow: true })
  await preview.start()
  const control = island.getByRole('switch')
  for (const checked of [true, false, true]) {
    await control.click()
    await expect(control).toBeChecked({ checked })
  }
  await preview.leave()
})

test('a paragraph beside a control previews where the design has it', async () => {
  const label = textLayer('Wi-Fi', { ...place(80, 12, 100, 32), fontSize: 24, htmlTag: 'p' })
  const { island } = await setUpSwitch({ inRow: true, beside: [label] })
  await preview.start()

  // The label and the switch have the same top, whatever margin a paragraph has by default.
  const words = await boxOf(island.locator('[data-layer="Wi-Fi"]'))
  const control = await boxOf(island.getByRole('switch'))
  expect(words.y).toBeCloseTo(control.y, 0)
  await preview.leave()
})

test('preview islands move with the frames the canvas draws, not ahead of them', async () => {
  const { island } = await setUpSwitch({ inRow: true })
  await preview.start()
  await expect(island.getByRole('switch')).toBeVisible()
  const { page } = editor

  /** Where the islands and the artboards the canvas drew are placed, read in the same frame. */
  const placed = () =>
    page.evaluate(() => {
      const islands = document.querySelector('[data-test-id="play-islands"] > div')
      const artboards = document.querySelector('[data-kalka-world]')
      if (!(islands instanceof HTMLElement) || !(artboards instanceof HTMLElement))
        throw new Error('Nothing is previewed')
      return { islands: islands.style.transform, artboards: artboards.style.transform }
    })
  const start = await placed()
  expect(start.islands).toBe(start.artboards)

  // The view moves while a document is being prepared, which holds the canvas as a slow frame does.
  const slowWork = await page.evaluateHandle(() => {
    const store = window.kalka?.getStore?.()
    if (!store) throw new Error('No open document')
    const work = store.preparationController.begin({
      kind: 'document-open',
      phase: 'materializing'
    })
    store.pan(80, 40)
    return work
  })
  try {
    await editor.canvas.waitForRender()
    const held = await placed()
    expect(held.islands).toBe(held.artboards)

    await slowWork.evaluate((work) => work.complete())
    await expect.poll(async () => (await placed()).islands).not.toBe(start.islands)
    const moved = await placed()
    expect(moved.islands).toBe(moved.artboards)
  } finally {
    // Completing twice does nothing; a canvas left held would stall the tests after this one.
    await slowWork.evaluate((work) => work.complete())
    await slowWork.dispose()
  }
  await preview.leave()
})

test('a Button behaviour maps its states and shows them in preview', async () => {
  // One colour per state, so what shows tells which state the button is in.
  const paints = {
    Default: solidPaint(0.2, 0.4, 0.9),
    Hover: solidPaint(0.4, 0.4, 0.7),
    Pressed: solidPaint(0.6, 0.4, 0.5),
    Focus: solidPaint(0.7, 0.4, 0.4),
    Disabled: solidPaint(0.8, 0.4, 0.3)
  }
  const states = Object.entries(paints)
  const ids = await editor.arrange([
    {
      type: 'COMPONENT_SET',
      name: 'Button',
      ...place(120, 120, 520, 80),
      componentPropertyDefinitions: [variantProperty('Interaction', Object.keys(paints))],
      holds: states.map(([state, paint], column) =>
        variant(
          { Interaction: state },
          { ...place(20 + column * 100, 24, 80, 32), cornerRadius: 8, fills: [paint] }
        )
      )
    }
  ])
  const instance = await placeInstance(editor, ids['Interaction=Default'], { x: 120, y: 260 })
  await editor.select(ids.Button)

  const { page } = editor
  const section = await preview.addBehaviour(/Button/)
  await section.getByRole('combobox', { name: 'States' }).click()
  await page.getByRole('option', { name: 'Interaction' }).click()
  // Values named like states are mapped to them.
  for (const state of ['Hover', 'Pressed', 'Disabled'])
    await expect(section.getByRole('combobox', { name: `${state} state` })).toHaveText(
      new RegExp(state)
    )

  await preview.start()
  const button = preview.island(instance).getByRole('button')
  const expectState = (state: keyof typeof paints) =>
    expect(button).toHaveCSS('background-color', colorToCSS(paints[state].color))
  await expectState('Default')
  await button.hover()
  await expectState('Hover')
  await page.mouse.down()
  await expectState('Pressed')
  await page.mouse.up()
  await expectState('Hover')
  await page.mouse.move(4, 400)
  await expectState('Default')
  await preview.leave('Escape')
})

/** Types in a previewed field as a visitor would, after what it already holds. */
async function typeAfter(words: string) {
  await editor.press('End')
  await editor.page.keyboard.type(words)
}

test('a Text field takes typing in preview without triggering shortcuts', async () => {
  const words = textLayer('Name', {
    ...place(10, 10, 180, 16),
    componentPropertyReferences: [{ propertyId: 'value', field: 'TEXT' }]
  })
  const { Field } = await editor.arrange([
    {
      type: 'COMPONENT',
      name: 'Field',
      ...place(120, 120, 200, 36),
      cornerRadius: 6,
      fills: [WHITE],
      componentPropertyDefinitions: [
        { id: 'value', name: 'Value', type: 'TEXT', defaultValue: 'Name' }
      ],
      holds: [words]
    }
  ])
  const behaviour: Behaviour = {
    kind: 'textField',
    texts: { value: { propertyId: 'value' } },
    booleans: {},
    numbers: {},
    parts: {}
  }
  await editor.page.evaluate(([id, value]) => window.kalka?.getStore?.()?.setBehaviour(id, value), [
    Field,
    behaviour
  ] as const)
  const instance = await placeInstance(editor, Field, { x: 120, y: 220 })
  await preview.start()

  // A real input: typing, the caret and the selection are the browser's. R, T and V are tools
  // on the canvas.
  const input = preview.island(instance).locator('input')
  await expect(input).toHaveValue('Name')
  await input.click()
  await typeAfter(' Vera T')
  await editor.press('Home', 'Shift+ArrowRight')
  await editor.page.keyboard.type('S')
  await expect(input).toHaveValue('Same Vera T')
  expect((await editor.view()).tool).toBe('SELECT')

  await preview.leave()
  await expect(preview.island(instance)).toHaveCount(0)
})

// A plain box becomes a field from the panel alone, which gives it the text layer it lacks.
for (const { title, kind, element, typed, holds } of [
  {
    title: 'a rectangle made a Textarea gets its text layer from the panel and takes typing',
    kind: /Textarea/,
    element: 'textarea',
    typed: ' typed\nsecond line',
    holds: 'Text typed\nsecond line'
  },
  {
    title: 'a frame made a Text field from the panel takes typing in preview',
    kind: /Text field/,
    element: 'input',
    typed: ' typed',
    holds: 'Text typed'
  }
]) {
  test(title, async () => {
    const { Plain } = await editor.arrange([
      { type: 'COMPONENT', name: 'Plain', ...place(120, 120, 260, 100), fills: [WHITE] }
    ])
    await editor.select(Plain)
    const section = await preview.addBehaviour(kind)
    await expect(section.getByRole('status')).toHaveText('Still needed: Text.')
    await section.getByRole('button', { name: 'Add text layer' }).click()
    await expect(section.getByText('Ready', { exact: true })).toBeVisible()

    const instance = await placeInstance(editor, Plain, { x: 120, y: 300 })
    await preview.start()
    const field = preview.island(instance).locator(element)
    await field.click()
    await typeAfter(typed)
    await expect(field).toHaveValue(holds)
    await preview.leave()
  })
}
