import { expect, test } from '@playwright/test'

import { placeInstance, variant, variantProperty } from '#tests/helpers/editor/components'
import { place } from '#tests/helpers/editor/layout'
import { solidPaint } from '#tests/helpers/editor/paint'
import { useEditor } from '#tests/helpers/editor/session'

const editor = useEditor()

const RED = solidPaint(1, 0, 0)
const BLUE = solidPaint(0, 0, 1)

/** A Button with a red box, and a selected instance of it whose box was painted blue. */
async function arrangeEditedInstance() {
  const main = await editor.arrange([
    {
      type: 'COMPONENT',
      name: 'Button',
      ...place(80, 80, 120, 40),
      holds: [{ type: 'RECTANGLE', name: 'Box', ...place(0, 0, 120, 40), fills: [RED] }]
    }
  ])
  const instance = await placeInstance(editor, main.Button, { x: 300, y: 80 })
  const [box] = (await editor.layer(instance)).childIds
  await editor.page.evaluate(
    ([id, paint]) => window.kalka?.getStore?.()?.updateNodeWithUndo(id, { fills: [paint] }, 'Fill'),
    [box, BLUE] as const
  )
  await editor.select(instance)
  return { main, instance, box }
}

const expectPaint = (id: string, { color }: typeof RED) =>
  expect.poll(async () => (await editor.layer(id)).fills[0]).toMatchObject({ color })

test('the instance reset menu resets one kind of change or all of them', async () => {
  const { box } = await arrangeEditedInstance()
  const { page } = editor
  const menu = page.getByTestId('instance-reset-trigger')
  await menu.click()
  await expect(page.getByTestId('instance-reset-all')).toHaveText('Reset all changes')
  await expect(page.getByTestId('instance-reset-fill')).toHaveText('Reset fill')
  await page.getByTestId('instance-reset-fill').click()
  await expectPaint(box, RED)
  // Nothing left to reset: the menu goes away.
  await expect(menu).toHaveCount(0)

  await editor.press('Mod+z')
  await expectPaint(box, BLUE)
  await menu.click()
  await page.getByTestId('instance-reset-all').click()
  await expectPaint(box, RED)
})

test('Push changes to main component gives the edit to every instance', async () => {
  const { main } = await arrangeEditedInstance()
  const other = await placeInstance(editor, main.Button, { x: 300, y: 200 })
  const [otherBox] = (await editor.layer(other)).childIds
  await expectPaint(otherBox, RED)

  await editor.page.getByTestId('instance-reset-trigger').click()
  await editor.page.getByTestId('instance-push-changes').click()
  await expectPaint(main.Box, BLUE)
  await expectPaint(otherBox, BLUE)
})

test('Restore main component brings a deleted main component back', async () => {
  const { main, instance } = await arrangeEditedInstance()
  await editor.select(main.Button)
  await editor.press('Delete')
  await expect.poll(async () => (await editor.layers()).map(({ id }) => id)).toEqual([instance])

  await editor.select(instance)
  await editor.page.getByTestId('instance-restore-main').click()
  await expect(editor.page.getByTestId('instance-go-to-main')).toBeVisible()
  const { componentId } = await editor.layer(instance)
  expect((await editor.layer(componentId ?? '')).type).toBe('COMPONENT')
})

test('Select matching layers (Cmd+Alt+A) selects the layers of the same name', async () => {
  const { Inner, Card } = await editor.arrange([
    {
      type: 'FRAME',
      name: 'Card',
      ...place(0, 0, 200, 200),
      holds: [{ type: 'RECTANGLE', name: 'Inner', ...place(0, 0, 20, 20) }]
    },
    { type: 'RECTANGLE', name: 'Dot', ...place(300, 0, 20, 20) },
    { type: 'RECTANGLE', name: 'Other', ...place(400, 0, 20, 20) }
  ])
  await editor.change(Inner, { name: 'Dot' })
  const dot = (await editor.layers()).find(({ name }) => name === 'Dot')
  expect(dot?.id).not.toBe(Card)

  await editor.select(Inner)
  await editor.press('Mod+Alt+KeyA')
  await expect
    .poll(async () => new Set(await editor.selection()))
    .toEqual(new Set([Inner, dot?.id]))
})

test('the playground tries a variant without changing the file', async () => {
  const { page } = editor
  const { Chip } = await editor.arrange([
    {
      type: 'COMPONENT_SET',
      name: 'Chip',
      ...place(80, 80, 300, 60),
      componentPropertyDefinitions: [variantProperty('Size', ['Small', 'Large'])],
      holds: [
        variant({ Size: 'Small' }, place(0, 0, 80, 40)),
        variant({ Size: 'Large' }, place(150, 0, 140, 40))
      ]
    }
  ])
  await editor.select(Chip)
  const layerCount = () => page.evaluate(() => window.kalka?.getStore?.()?.graph.nodeCount)
  const before = await layerCount()

  await page.getByTestId('component-playground-open').click()
  const playground = page.getByTestId('component-playground')
  await expect(playground.getByRole('img', { name: 'Chip' })).toBeVisible()
  await playground.getByTestId('playground-property-Size').getByRole('combobox').click()
  await page.getByRole('option', { name: 'Large' }).click()
  await expect(playground.getByTestId('playground-reset')).toBeEnabled()

  await editor.press('Escape')
  await expect(playground).toBeHidden()
  expect(await layerCount()).toBe(before)
  expect(await editor.selection()).toEqual([Chip])
})
