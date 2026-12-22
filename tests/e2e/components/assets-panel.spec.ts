import { expect, test } from '@playwright/test'

import { variant, variantProperty } from '#tests/helpers/editor/components'
import { place } from '#tests/helpers/editor/layout'
import { LibraryDesk } from '#tests/helpers/editor/libraries'
import { boxOf, openEditor, useEditor, type LayerPlan } from '#tests/helpers/editor/session'
import { textLayer } from '#tests/helpers/editor/text'
import { propertySection } from '#tests/helpers/properties'

const editor = useEditor()
const desk = new LibraryDesk(editor)

const buttonVariant = (type: string, width: number, x: number): LayerPlan =>
  variant(
    { Type: type },
    { ...place(x, 0, width, 40), holds: [textLayer(type, { ...place(0, 0, width - 24, 20) })] }
  )

/** A library's Button with two types, one of them drawn twice, and a plain Card. */
function arrangeButtonAndCard() {
  return editor.arrange([
    {
      type: 'COMPONENT_SET',
      name: 'Button',
      ...place(80, 80, 260, 100),
      sourceLibraryKey: 'lk-test-library',
      symbolDescription: 'Reusable button component',
      symbolLinks: [{ uri: 'https://example.com/button', displayName: 'Button docs' }],
      componentPropertyDefinitions: [
        variantProperty('Type', ['Primary', 'Secondary'], 'Secondary')
      ],
      holds: [
        buttonVariant('Primary', 96, 0),
        buttonVariant('Secondary', 132, 120),
        variant({ Type: 'Secondary' }, { ...place(280, 0, 132, 40), name: 'Second secondary' })
      ]
    },
    { type: 'COMPONENT', name: 'Card', ...place(80, 240, 160, 100) }
  ])
}

const words = async (id: string) =>
  Promise.all(
    (await editor.layer(id)).childIds.map(async (child) => (await editor.layer(child)).text)
  )

test('assets panel groups component sets and says what each one is', async () => {
  await arrangeButtonAndCard()
  await desk.showAssets({ asList: true })
  await expect(desk.assets()).toHaveCount(2)
  await expect(desk.assets('Card')).toBeVisible()
  // The variants are inside their set, not beside it.
  await expect(desk.panel).not.toContainText('Type=')

  const button = desk.assets('Button')
  for (const [part, saying] of [
    ['asset-variant-summary', 'Type'],
    ['asset-library-badge', 'Library'],
    ['asset-description', 'Reusable button component'],
    ['asset-variant-conflict', 'Duplicate variant values']
  ])
    await expect(button.getByTestId(part)).toContainText(saying)
  await expect(button.getByTestId('asset-docs')).toBeVisible()

  await button.click()
  const details = editor.page.getByTestId('asset-details-dialog')
  await expect(details).toContainText('Button')
  for (const [part, saying] of [
    ['description', 'Reusable button component'],
    ['library', 'lk-test-library'],
    ['property', 'Type']
  ])
    await expect(details.getByTestId(`asset-details-${part}`)).toContainText(saying)
  for (const part of ['preview', 'preview-image', 'docs'])
    await expect(details.getByTestId(`asset-details-${part}`)).toBeVisible()
  await editor.page.getByTestId('asset-details-close').click()
  await expect(details).toBeHidden()
})

test('assets search narrows the list to what it says', async () => {
  await arrangeButtonAndCard()
  await desk.showAssets({ asList: true })
  const search = editor.page.getByTestId('assets-search')
  await search.fill('card')
  await expect(desk.assets()).toHaveCount(1)
  await expect(desk.assets('Card')).toBeVisible()

  await search.fill('missing asset')
  await expect(editor.page.getByTestId('assets-empty')).toBeVisible()
  await expect(desk.assets()).toHaveCount(0)
  await search.fill('')
  await expect(desk.assets()).toHaveCount(2)
})

test('assets panel groups component sets and inserts the default variant', async () => {
  const ids = await arrangeButtonAndCard()
  await desk.showAssets({ asList: true })
  await desk.insert(desk.assets('Card'))
  expect(await editor.selected()).toMatchObject({ type: 'INSTANCE', componentId: ids.Card })

  // The first variant on the canvas is the default, whatever default the property names.
  await desk.insert(desk.assets('Button'))
  const [page] = await editor.pages()
  const inserted = await editor.selected()
  expect(inserted).toMatchObject({
    type: 'INSTANCE',
    componentId: ids['Type=Primary'],
    parentId: page.id,
    width: 96
  })
  expect(await words(inserted.id)).toEqual(['Primary'])

  const variants = propertySection(editor.page, 'Variants')
  await variants.getByRole('combobox', { name: 'Type' }).click()
  await editor.page.getByRole('option', { name: 'Secondary' }).click()
  await expect
    .poll(() => editor.layer(inserted.id))
    .toMatchObject({ componentId: ids['Type=Secondary'], width: 132 })
  expect(await words(inserted.id)).toEqual(['Secondary'])
})

test('assets panel supports Figma-style views, component actions, and canvas drag', async () => {
  const { page } = editor
  const main = await page.evaluate(() => {
    const graph = window.kalka?.getStore?.()?.graph
    const shelf = graph?.addPage('Components')
    if (!graph || !shelf) throw new Error('No open document')
    const look = { name: 'Toolbar button', x: 100, y: 120, width: 96, height: 40 }
    return { page: shelf.id, id: graph.createNode('COMPONENT', shelf.id, look).id }
  })
  await desk.showAssets()
  await expect(page.getByRole('heading', { name: 'Components' })).toBeVisible()
  const asset = desk.assets('Toolbar button')
  const thumbnail = asset.locator('[data-slot="asset-thumbnail"]')
  await page.getByRole('button', { name: 'Grid view' }).click()
  const inGrid = await boxOf(thumbnail)
  await page.getByRole('button', { name: 'List view' }).click()
  await expect.poll(async () => (await boxOf(thumbnail)).width).toBeLessThan(inGrid.width / 2)

  await asset.click({ button: 'right' })
  await page.getByTestId('asset-context-go-to-main').click()
  await expect.poll(() => editor.selection()).toEqual([main.id])
  expect((await editor.pages()).find(({ open }) => open)?.id).toBe(main.page)

  await desk.showAssets()
  const sheet = await boxOf(editor.canvas.canvas)
  await asset.dragTo(editor.canvas.canvas, {
    targetPosition: { x: sheet.width / 2, y: sheet.height / 2 }
  })
  await expect.poll(async () => (await editor.selected()).type).toBe('INSTANCE')
  expect((await editor.selected()).componentId).toBe(main.id)
})

test('assets insertion accounts for entered container coordinates', async () => {
  const ids = await editor.arrange([
    {
      type: 'FRAME',
      name: 'Target',
      ...place(200, 150, 300, 240),
      holds: [{ type: 'RECTANGLE', name: 'Inside', ...place(20, 20, 100, 100) }]
    },
    { type: 'COMPONENT', name: 'Panel card', ...place(40, 40, 120, 60) }
  ])
  // Picking a layer of the frame in the Layers panel goes into the frame.
  const row = (id: string) => editor.page.locator(`[data-node-id="${id}"]`)
  await editor.page.getByTestId('left-panel-layers-tab').click()
  await row(ids.Target).getByRole('button', { name: 'Target' }).click()
  await row(ids.Inside).click()
  await expect.poll(() => editor.selection()).toEqual([ids.Inside])

  await desk.showAssets({ asList: true })
  await desk.insert(desk.assets('Panel card'))
  const inserted = await editor.selected()
  expect(inserted).toMatchObject({ componentId: ids['Panel card'], parentId: ids.Target })

  // In the frame's own coordinates, it is in the middle of what the window shows.
  const sheet = await boxOf(editor.canvas.canvas)
  const middle = await editor.spot(
    200 + inserted.x + inserted.width / 2,
    150 + inserted.y + inserted.height / 2
  )
  expect(middle.x).toBeCloseTo(sheet.x + sheet.width / 2, 0)
  expect(middle.y).toBeCloseTo(sheet.y + sheet.height / 2, 0)
})

test('demo exposes component set assets', async ({ page }) => {
  const demo = new LibraryDesk(await openEditor(page, '/demo?fixture'))
  await demo.showAssets({ asList: true })
  await expect(demo.panel).toContainText('Button')
  await expect(demo.panel).toContainText('2 variants · Variant')
  await expect(demo.panel).toContainText('Avatar')
  await expect(demo.panel).not.toContainText('Button/Primary')
})
