import { expect, test } from '@playwright/test'

import { LayersPanel } from '#tests/helpers/editor/layers-panel'
import { box } from '#tests/helpers/editor/layout'
import { openEditor, useEditor, type LayerPlan } from '#tests/helpers/editor/session'

const editor = useEditor()
const panel = () => new LayersPanel(editor)

const card: LayerPlan = {
  ...box('Card', 200, 120, 40, 40),
  type: 'FRAME',
  holds: [box('Photo', 60, 60, 20, 20)]
}

test('the demo lists its sections, and a click on a nested layer leaves it in place', async ({
  page
}) => {
  const demo = await openEditor(page, '/demo?fixture')
  const { rows } = new LayersPanel(demo)
  await expect(rows.filter({ hasText: 'Announcement system' }).first()).toBeVisible()
  await expect(rows.filter({ hasText: 'Components' }).first()).toBeVisible()

  const readFamily = () =>
    page.evaluate(() => {
      const graph = window.kalka?.getStore?.()?.graph
      const parentOf: Record<string, string | null> = {}
      for (const { id, parentId } of graph?.nodes.values() ?? []) parentOf[id] = parentId
      return parentOf
    })
  const middle = await page.evaluate(() => {
    const graph = window.kalka?.getStore?.()?.graph
    const nested = [...(graph?.nodes.values() ?? [])].find(
      ({ name }) => name === 'Source components'
    )
    if (!graph || !nested) throw new Error('The demo has no Source components')
    const { x, y } = graph.getAbsolutePosition(nested.id)
    return { x: x + nested.width / 2, y: y + nested.height / 2 }
  })
  const before = await readFamily()
  await demo.click(middle.x, middle.y)
  await expect.poll(() => demo.selection()).toHaveLength(1)
  expect(await readFamily()).toEqual(before)
  demo.expectNoCrash()
})

test('a drawn shape gets a row, which undo takes away', async () => {
  await editor.arrange([box('Already there', 40, 40)])
  await editor.draw('r', 150, 300, 50, 50)
  await expect(panel().rows).toHaveText(['Rectangle 1', 'Already there'])

  await editor.press('Mod+z')
  await expect(panel().rows).toHaveText(['Already there'])
})

test('Shift+A puts the selected layers in an auto layout frame, shown in their place', async () => {
  const { Left, Right } = await editor.arrange([
    box('Left', 60, 60, 100, 100),
    box('Right', 60, 60, 200, 100)
  ])
  await editor.press('Mod+a', 'Shift+A')

  await expect(panel().rows.first()).toHaveText('Frame')
  const [frame, ...others] = await editor.layers()
  expect(others).toEqual([])
  expect(frame).toMatchObject({ type: 'FRAME', layoutMode: 'HORIZONTAL', childIds: [Left, Right] })
})

test('grouped layers show under a numbered group, until they are ungrouped', async () => {
  await editor.arrange([box('Left', 60, 60, 100, 100), box('Right', 60, 60, 200, 100)])
  await editor.press('Mod+a', 'Mod+g')
  await expect(panel().rows.first()).toHaveText('Group 1')
  expect(await editor.layers()).toMatchObject([{ type: 'GROUP', name: 'Group 1' }])

  await editor.press('Shift+Mod+g')
  await expect(panel().rows).toHaveText(['Right', 'Left'])
})

for (const [how, leave] of [
  ['Enter', () => editor.press('Enter')],
  ['a click elsewhere', () => editor.click(500, 400)]
] as const) {
  test(`a name typed over a row is kept with ${how}`, async () => {
    await editor.arrange([box('Draft', 40, 40)])
    await panel().startRenaming('Draft')
    await panel().nameField.fill('Final')
    await leave()
    await expect(panel().nameField).toBeHidden()
    await expect(panel().rows).toHaveText(['Final'])
    expect(await editor.layers()).toMatchObject([{ name: 'Final' }])
  })
}

test('a layer whose name is cleared keeps the one it had', async () => {
  await editor.arrange([box('Below', 40, 40), box('Named', 40, 40)])
  await panel().startRenaming('Named')
  await panel().nameField.clear()
  await editor.press('Enter')
  await expect(panel().rows).toHaveText(['Named', 'Below'])
})

test('one click on an open frame selects it and two open its name, but neither folds it', async () => {
  const { Photo } = await editor.arrange([card])
  // Selecting what a frame holds unfolds it.
  await editor.select(Photo)
  await expect(panel().rows).toHaveText(['Card', 'Photo'])

  await panel().named('Card').click()
  await expect(panel().chosen).toHaveText(['Card'])
  await expect(panel().rows).toHaveText(['Card', 'Photo'])

  await panel().startRenaming('Card')
  await editor.press('Escape')
  await expect(panel().rows).toHaveText(['Card', 'Photo'])
})

test('the magnifier beside Layers opens the search', async () => {
  await editor.page.getByTestId('layers-find').click()
  await expect(editor.page.getByTestId('find-panel')).toBeVisible()
  await editor.page.keyboard.press('Escape')
})
