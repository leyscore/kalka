import { expect, test } from '@playwright/test'

import { shadow, solid, usePanel, type Sketch } from '#tests/helpers/panel'
import { openLayerSection, propertySection } from '#tests/helpers/properties'

/** Where a style is kept: a hidden layer that wears it, found by the id its file gave it. */
const STYLES = {
  FILL: { id: '1:100', name: 'Brand/Primary' },
  TEXT: { id: '1:101', name: 'Type/Display' },
  EFFECT: { id: '1:102', name: 'Effects/Card' },
  GRID: { id: '1:103', name: 'Grid/12 columns' }
} as const
const PRIMARY = solid(0.9, 0.2, 0.15)

function definition(style: keyof typeof STYLES, look: Sketch): Sketch {
  return { ...look, name: STYLES[style].name, sharedStyleType: style, internalOnly: true }
}

let target = ''

const bench = usePanel('/', async (opened) => {
  const type = { fontFamily: 'Inter', fontSize: 30, fontWeight: 700, lineHeight: 38 }
  const columns = { pattern: 'COLUMNS', count: 12, gutterSize: 16, visible: true } as const
  const ids = await opened.sketch(
    definition('FILL', { type: 'RECTANGLE', fills: [PRIMARY] }),
    definition('TEXT', { type: 'TEXT', ...type }),
    definition('EFFECT', { type: 'RECTANGLE', effects: [shadow({ offset: { x: 0, y: 6 } })] }),
    definition('GRID', { type: 'FRAME', layoutGrids: [columns] })
  )
  await opened.ask(
    ({ editor, with: named }) => {
      for (const [index, layer] of named.layers.entries()) {
        const { source } = editor.graph.getNode(layer) ?? {}
        if (source) editor.graph.updateNode(layer, { source: { ...source, id: named.ids[index] } })
      }
    },
    { layers: ids, ids: Object.values(STYLES).map(({ id }) => id) }
  )
  target = await opened.inspect({ type: 'FRAME', x: 120, y: 100, width: 240, height: 160 })
})

const section = (name: string) => propertySection(bench().page, name)

/** Applies a style from a section's Style button, as Figma's style picker. */
async function chooseStyle(kind: string, option: string) {
  const picker = `${kind}-style-picker`
  await bench().page.getByTestId(picker).click()
  const list = bench().page.getByTestId(`${picker}-content`)
  await list.locator(`[data-${kind}-style=${JSON.stringify(option)}]`).click()
  await bench().canvas.waitForRender()
}

const fillStyles = async (...ids: string[]) =>
  (await bench().readAll(ids, 'fillStyleId')).map(({ fillStyleId }) => fillStyleId)

test('unbound paint styles use one Style button in the section header', async () => {
  const kinds = { Fill: 'fill', Stroke: 'stroke', Effects: 'effect' }
  for (const [name, kind] of Object.entries(kinds)) {
    await expect(section(name).getByTestId(`${kind}-style-picker`)).toHaveCount(1)
    await expect(section(name).getByTestId(`applied-${kind}-style`)).toHaveCount(0)
    await expect(section(name)).toHaveScreenshot(`${name.toLowerCase()}-unbound-style.png`)
  }
})

test('applies fill, stroke, effect, and grid styles from local definitions', async () => {
  const { page } = bench()
  const { EFFECT, FILL, GRID } = STYLES
  await openLayerSection(page, 'guides')
  for (const [kind, { name }] of Object.entries({
    fill: FILL,
    stroke: FILL,
    effect: EFFECT,
    grid: GRID
  }))
    await chooseStyle(kind, name)
  await expect(page.getByTestId('applied-fill-style')).toContainText('Primary')
  await expect(page.getByTestId('applied-grid-style')).toContainText(GRID.name)
  for (const name of ['Fill', 'Effects'])
    await expect(section(name)).toHaveScreenshot(`${name.toLowerCase()}-applied-style.png`)

  const ids = ['fillStyleId', 'strokeStyleId', 'effectStyleId', 'gridStyleId'] as const
  const styled = await bench().read(target, ...ids)
  expect(ids.map((key) => styled[key])).toEqual([FILL.id, FILL.id, EFFECT.id, GRID.id])
  const { effects, fills, layoutGrids } = await bench().read(
    target,
    'effects',
    'fills',
    'layoutGrids'
  )
  expect([effects.length, layoutGrids.length]).toEqual([1, 1])
  expect(fills[0].color).toEqual(PRIMARY.color)
})

test('detaching keeps the values and undo restores the reference', async () => {
  const styleAndRed = async () => {
    const { fillStyleId, fills } = await bench().read(target, 'fillStyleId', 'fills')
    return [fillStyleId, fills[0].color.r]
  }
  await bench().page.getByTestId('fill-style-detach').click()
  await expect.poll(styleAndRed).toEqual([null, 0.9])
  await bench().canvas.undo()
  expect(await styleAndRed()).toEqual([STYLES.FILL.id, 0.9])
})

test('changing a stroke weight keeps its colour style', async () => {
  const { strokes } = await bench().read(target, 'strokes')
  await bench().ask(({ editor, with: edit }) => editor.updateNodeWithUndo(edit.id, edit.look), {
    id: target,
    look: { strokes: strokes.map((stroke) => ({ ...stroke, weight: 6 })) }
  })
  const { strokeStyleId } = await bench().read(target, 'strokeStyleId')
  expect(strokeStyleId).toBe(STYLES.FILL.id)
})

test('a text style is picked from Typography', async () => {
  const text = await bench().inspect({ type: 'TEXT', text: 'Shared style', x: 420, y: 120 })
  await chooseStyle('text', STYLES.TEXT.name)
  expect(await bench().read(text, 'textStyleId', 'fontSize')).toEqual({
    textStyleId: STYLES.TEXT.id,
    fontSize: 30
  })
})

test('a style applies to a mixed selection in one undo step', async () => {
  const [other] = await bench().sketch({ type: 'FRAME', x: 120, y: 320, width: 240, height: 120 })
  await bench().select(target, other)
  const { id, name } = STYLES.FILL
  await chooseStyle('fill', name)
  expect(await fillStyles(target, other)).toEqual([id, id])
  await bench().canvas.undo()
  expect(await fillStyles(target, other)).toEqual([id, null])
})

test('creates a colour style from a fill and edits every layer using it', async () => {
  const { page } = bench()
  const box = { type: 'RECTANGLE' as const, x: 640, width: 120, height: 80 }
  const boxes = await bench().sketch(
    { ...box, y: 100, fills: [solid(0.2, 0.4, 0.4)] },
    { ...box, y: 240, fills: [solid(0.8, 0.4, 0.4)] }
  )
  const colors = async () =>
    (await bench().readAll(boxes, 'fills')).map(({ fills: [{ color }] }) => [
      color.r,
      color.g,
      color.b
    ])
  const both = (...color: number[]) => [color, color]

  await bench().select(boxes[0])
  await page.getByTestId('fill-style-picker').click()
  await page.getByTestId('fill-style-create').click()
  await page.getByTestId('fill-style-name').fill('Brand/Accent')
  await page.getByTestId('fill-style-create-submit').click()
  await expect(page.getByTestId('applied-fill-style')).toContainText('Accent')

  await bench().select(boxes[1])
  await chooseStyle('fill', 'Brand/Accent')
  expect(await colors()).toEqual(both(0.2, 0.4, 0.4))
  const [style, same] = await fillStyles(...boxes)
  expect(style).toBeTruthy()
  expect(same).toBe(style)

  await page.getByTestId('fill-style-edit').click()
  const editor = page.getByTestId('fill-style-editor')
  await bench().type(editor.locator('[data-property="color-hex"]'), '0000FF')
  await expect.poll(colors).toEqual(both(0, 0, 1))
  await page.keyboard.press('Escape')
  await bench().ask(({ editor }) => editor.undo.undo(), null)
  expect(await colors()).toEqual(both(0.2, 0.4, 0.4))
})

test('lists colour, effect and grid styles in Local styles when nothing is selected', async () => {
  const { page } = bench()
  await bench().select()
  const local = page.getByTestId('local-styles')
  await expect(local.locator('[data-local-styles="FILL"]')).toContainText('Primary')
  await expect(local.locator('[data-local-fill-style="Brand/Accent"]')).toBeVisible()
  await expect(local.locator('[data-local-effect-style="Effects/Card"]')).toBeVisible()
  await expect(local.locator('[data-local-grid-style="Grid/12 columns"]')).toBeVisible()
  await local.locator('[data-local-effect-style="Effects/Card"]').click()
  await expect(page.getByTestId('effect-style-editor')).toBeVisible()
})

test('describes a style in its editor and duplicates it from Local styles', async () => {
  const { page } = bench()
  await page.keyboard.press('Escape')
  await bench().select()
  const local = page.getByTestId('local-styles')
  const accent = local.locator('[data-local-fill-style="Brand/Accent"]')
  await accent.click()
  const description = page
    .getByTestId('fill-style-editor')
    .locator('[data-property="style-description"]')
  await description.fill('Links and focus rings')
  await description.blur()
  const described = () =>
    bench().ask(
      ({ editor }) =>
        [...editor.graph.getAllNodes()]
          .filter((node) => node.name.startsWith('Brand/Accent') && node.sharedStyleType === 'FILL')
          .map((node) => node.symbolDescription),
      null
    )
  await expect.poll(described).toEqual(['Links and focus rings'])
  await page.keyboard.press('Escape')

  await accent.click({ button: 'right' })
  await page.getByTestId('fill-style-duplicate').click()
  // The copy is named apart from its original, so the list tells them apart.
  await expect(local.locator('[data-local-fill-style="Brand/Accent"]')).toHaveCount(1)
  await expect(local.locator('[data-local-fill-style="Brand/Accent copy"]')).toHaveCount(1)
  await expect.poll(described).toEqual(['Links and focus rings', 'Links and focus rings'])
})

test('renaming a style again and again leaves its name ready to type over', async () => {
  const { page } = bench()
  await bench().select()
  const row = (name: string) => page.locator(`[data-local-effect-style="${name}"]`)
  const field = page.getByTestId('effect-style-rename-input')

  await row('Effects/Card').dblclick()
  await expect(field).toBeFocused()
  await page.keyboard.type('Effects/Raised')
  await page.keyboard.press('Enter')

  await row('Effects/Raised').dblclick()
  await expect(field).toBeFocused()
  await page.keyboard.press('Escape')

  await row('Effects/Raised').click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Rename style' }).click()
  await expect(field).toBeFocused()
  await page.keyboard.type('Effects/Card')
  await page.keyboard.press('Enter')
  await expect(row('Effects/Card')).toBeVisible()
})
