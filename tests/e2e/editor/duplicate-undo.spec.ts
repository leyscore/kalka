import { expect, test } from '@playwright/test'

import { useEditor } from '#tests/helpers/editor/session'

const editor = useEditor()

/** The layers of the document, their rows in the panel, and what undo and redo would do. */
async function whereItStands() {
  const rows = await editor.page.getByTestId('layers-item').allTextContents()
  const history = await editor.page.evaluate(() => {
    const undo = window.kalka?.getStore?.()?.undo
    return { undo: undo?.undoLabel, redo: undo?.redoLabel }
  })
  return { layers: (await editor.layers()).length, rows, ...history }
}

/** Expects this state now, and still after the panel and the autosave had time to answer. */
async function expectSettled(state: Partial<Awaited<ReturnType<typeof whereItStands>>>) {
  await expect.poll(whereItStands).toMatchObject(state)
  await editor.page.waitForTimeout(1500)
  expect(await whereItStands()).toMatchObject(state)
}

test('undo after option-drag duplicate removes the copy', async () => {
  const { name } = await editor.draw('r', 120, 120, 120, 90)

  await editor.page.keyboard.down('Alt')
  await editor.drag({ x: 180, y: 165 }, { x: 340, y: 165 })
  await editor.page.keyboard.up('Alt')
  await expect.poll(whereItStands).toMatchObject({ layers: 2, rows: [name, name] })

  await editor.press('Mod+z')
  await expectSettled({ layers: 1, rows: [name], redo: 'Duplicate' })

  await editor.press('Mod+Shift+z')
  await expectSettled({ layers: 2, rows: [name, name], undo: 'Duplicate' })
})
