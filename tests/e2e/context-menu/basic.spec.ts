import { expect, test } from '@playwright/test'

import { useEditor, type LayerPlan } from '#tests/helpers/editor/session'

const editor = useEditor('/')

const CARD: LayerPlan = {
  type: 'RECTANGLE',
  name: 'Card',
  x: 300,
  y: 200,
  width: 120,
  height: 80
}
/** Inside `CARD`. */
const ON_CARD = [360, 240] as const

const menu = () => editor.page.getByRole('menu')
const item = (command: string) => editor.page.getByTestId(`context-${command}`)

/** Opens the menu on the card, or where told. */
async function openMenu([x, y]: readonly [number, number] = ON_CARD) {
  await editor.click(x, y, 'right')
  await expect(menu()).toBeVisible()
}

async function choose(command: string) {
  await item(command).click()
  await expect(menu()).toHaveCount(0)
}

test('the menu of the empty canvas offers nothing that needs a layer', async () => {
  await openMenu([500, 400])
  await expect(item('copy')).toHaveAttribute('data-disabled', '')
  await expect(item('delete')).toHaveAttribute('data-disabled', '')
  expect(await editor.selection()).toEqual([])
})

test('draw shape and right-click selects it', async () => {
  const { Card } = await editor.arrange([CARD])
  await openMenu()
  expect(await editor.selection()).toEqual([Card])
  await expect(item('copy')).toBeEnabled()
})

test('context menu shows expected items', async () => {
  await editor.arrange([CARD])
  await openMenu()
  const everyday = [
    'copy',
    'cut',
    'duplicate',
    'delete',
    'group',
    'toggle-visibility',
    'toggle-lock'
  ]
  for (const command of everyday) await expect(item(command), command).toBeVisible()
  // One layer has nothing to be joined with.
  await expect(item('boolean-union')).toHaveCount(0)

  // Stacking order and flips open from Arrange, shape conversions from Convert.
  await expect(item('bring-to-front')).toHaveCount(0)
  await item('arrange').click({ force: true })
  for (const command of ['bring-to-front', 'send-to-back', 'flip-horizontal']) {
    await expect(item(command), command).toBeVisible()
  }
  await item('convert').click({ force: true })
  for (const command of ['flatten', 'outline-text', 'outline-stroke']) {
    await expect(item(command), command).toBeVisible()
  }
})

test('duplicate via context menu works', async () => {
  const { Card } = await editor.arrange([CARD])
  await openMenu()
  await choose('duplicate')
  const copy = await editor.selected()
  expect(copy.id).not.toBe(Card)
  expect(copy).toMatchObject({ type: 'RECTANGLE', width: 120, height: 80 })
  expect(await editor.layers()).toHaveLength(2)
})

test('toggle visibility via context menu', async () => {
  const { Card } = await editor.arrange([CARD])
  await openMenu()
  await choose('toggle-visibility')
  expect((await editor.layer(Card)).visible).toBe(false)

  // A hidden layer has nothing to click on the canvas: its row brings it back.
  await editor.page.getByRole('treeitem', { name: 'Card' }).click({ button: 'right' })
  await choose('toggle-visibility')
  expect((await editor.layer(Card)).visible).toBe(true)
})

test('toggle lock via context menu', async () => {
  const { Card } = await editor.arrange([CARD])
  await openMenu()
  await choose('toggle-lock')
  expect((await editor.layer(Card)).locked).toBe(true)

  // A locked layer is not picked from the canvas, as in Figma: its row unlocks it.
  await editor.press('Escape')
  await editor.click(...ON_CARD)
  expect(await editor.selection()).toEqual([])
  await editor.page.getByRole('treeitem', { name: 'Card' }).click({ button: 'right' })
  await choose('toggle-lock')
  expect((await editor.layer(Card)).locked).toBe(false)
})

test('delete via context menu removes node', async () => {
  await editor.arrange([CARD, { ...CARD, name: 'Neighbor', x: 500 }])
  await openMenu()
  await choose('delete')
  expect((await editor.layers()).map((layer) => layer.name)).toEqual(['Neighbor'])
})

test('group via context menu', async () => {
  const { Card, Neighbor } = await editor.arrange([CARD, { ...CARD, name: 'Neighbor', x: 500 }])
  await editor.select(Card, Neighbor)
  await openMenu()
  await choose('group')
  expect(await editor.layers()).toMatchObject([{ type: 'GROUP', childIds: [Card, Neighbor] }])

  // The canvas picks what a group holds, so the group's row takes it apart again.
  await editor.page.getByRole('treeitem', { name: 'Group' }).click({ button: 'right' })
  await editor.page.getByRole('menuitem', { name: /^Ungroup/ }).click()
  await expect(menu()).toHaveCount(0)
  expect((await editor.layers()).map((layer) => layer.name)).toEqual(['Card', 'Neighbor'])
})

test('create component via context menu', async () => {
  await editor.arrange([CARD])
  await openMenu()
  await choose('create-component')
  const [component, ...rest] = await editor.layers()
  expect(rest).toEqual([])
  expect(component).toMatchObject({ type: 'COMPONENT', x: 300, y: 200, width: 120, height: 80 })
})

test('outline stroke is disabled for fill-only shapes', async () => {
  await editor.arrange([CARD])
  await openMenu()
  await item('convert').click({ force: true })
  await expect(item('flatten')).toBeEnabled()
  await expect(item('outline-stroke')).toHaveAttribute('data-disabled', '')
})

test('Copy/Paste as submenu exists', async () => {
  await editor.arrange([CARD])
  await openMenu()
  await expect(item('copy-as-svg')).toHaveCount(0)
  await item('copy-paste-as').click({ force: true })
  await expect(item('copy-as-svg')).toBeVisible()
  await expect(item('copy-as-jsx')).toBeVisible()
})

test('right-clicking a layer inside the selection keeps the selection', async () => {
  const { Button } = await editor.arrange([
    {
      type: 'FRAME',
      name: 'Button',
      x: 300,
      y: 200,
      width: 200,
      height: 80,
      holds: [{ type: 'RECTANGLE', name: 'Label', x: 40, y: 20, width: 120, height: 40 }]
    }
  ])
  await editor.select(Button)
  await openMenu([400, 240])
  expect(await editor.selection()).toEqual([Button])
})

test('right-click on a frame name selects that frame, as a left click does', async () => {
  const { Landing } = await editor.arrange([
    { type: 'FRAME', name: 'Landing', x: 300, y: 200, width: 300, height: 200 }
  ])
  // The name sits just above the frame's top-left corner.
  await openMenu([312, 192])
  expect(await editor.selection()).toEqual([Landing])
  await expect(item('copy')).toBeEnabled()
})
