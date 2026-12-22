import { expect, test } from '@playwright/test'

import { placeInstance } from '#tests/helpers/editor/components'
import { box, place } from '#tests/helpers/editor/layout'
import { solidPaint } from '#tests/helpers/editor/paint'
import { useEditor } from '#tests/helpers/editor/session'
import { openAppMenu } from '#tests/helpers/menu'

const editor = useEditor('/')

/** A Tile component holding a box, and one instance of it beside, selected. */
async function tileAndInstance() {
  const { Tile, Box } = await editor.arrange([
    {
      type: 'COMPONENT',
      name: 'Tile',
      ...place(100, 100, 120, 80),
      holds: [box('Box', 120, 80)]
    }
  ])
  const instance = await placeInstance(editor, Tile, { x: 300, y: 100 })
  await editor.select(instance)
  return { component: Tile, componentBox: Box, instance }
}

test('create component from selection (⌘⌥K)', async () => {
  const { page } = editor
  const drawn = await editor.draw('r', 100, 100, 120, 80)
  await editor.press('Mod+Alt+k')

  await expect.poll(async () => (await editor.selected()).type).toBe('COMPONENT')
  const component = await editor.selected()
  expect(await editor.layers()).toMatchObject([{ id: component.id, width: 120, height: 80 }])
  expect([component.id, ...component.childIds]).toContain(drawn.id)

  // The design panel and the layers panel both show it as a component.
  await expect(page.getByRole('img', { name: 'COMPONENT' })).toBeVisible()
  await expect(page.locator(`[data-node-id="${component.id}"]`)).toBeVisible()
})

test('create instance from component (Object menu)', async () => {
  const { component } = await tileAndInstance()
  await editor.select(component)
  const menu = await openAppMenu(editor.page, 'Object')
  await menu.getByRole('menuitem', { name: 'Create Instance' }).click()

  await expect.poll(async () => (await editor.layers()).length).toBe(3)
  expect(await editor.selected()).toMatchObject({ type: 'INSTANCE', componentId: component })
})

test('instance shows its type and what can be done with it in design panel', async () => {
  const { component } = await tileAndInstance()
  const { page } = editor
  await expect(page.getByRole('img', { name: 'INSTANCE' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Detach instance' })).toBeVisible()

  await page.getByRole('button', { name: 'Go to main component' }).click()
  await expect.poll(() => editor.selection()).toEqual([component])
})

test('modifying component propagates to instance', async () => {
  const { componentBox, instance } = await tileAndInstance()
  const fills = [solidPaint(1, 0, 0)]
  await editor.page.evaluate(
    ([id, paint]) => window.kalka?.getStore?.()?.updateNodeWithUndo(id, { fills: paint }, 'Fill'),
    [componentBox, fills] as const
  )

  const [instanceBox] = (await editor.layer(instance)).childIds
  await expect.poll(async () => (await editor.layer(instanceBox)).fills).toMatchObject(fills)
  await editor.press('Mod+z')
  await expect.poll(async () => (await editor.layer(instanceBox)).fills).not.toMatchObject(fills)
})

test('detach instance converts to frame', async () => {
  await tileAndInstance()
  await editor.page.getByRole('button', { name: 'Detach instance' }).click()

  await expect.poll(async () => (await editor.selected()).type).toBe('FRAME')
  const detached = await editor.selected()
  expect(detached.componentId).toBeNull()
  expect(detached.childIds).toHaveLength(1)
  expect(detached.x).toBe(300)
})
