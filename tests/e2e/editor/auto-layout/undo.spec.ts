import { expect, test } from '@playwright/test'

import { useEditor, type LayerPlan } from '#tests/helpers/editor/session'

const editor = useEditor()

/** Puts one frame on the page with these settings, selected. */
async function frameWith(settings: Partial<LayerPlan>) {
  const { Board } = await editor.arrange([
    { type: 'FRAME', name: 'Board', x: 100, y: 100, width: 320, height: 240, ...settings }
  ])
  await editor.select(Board)
  return () => editor.layer(Board)
}

test('wrap clears automatic spacing and restores both properties with one Undo', async () => {
  const spread = { layoutWrap: 'NO_WRAP', primaryAxisAlign: 'SPACE_BETWEEN' } as const
  const board = await frameWith({ layoutMode: 'HORIZONTAL', ...spread })

  await editor.page.getByRole('button', { name: 'Wrap layout', exact: true }).click()
  await expect.poll(board).toMatchObject({ layoutWrap: 'WRAP', primaryAxisAlign: 'MIN' })
  await editor.press('Mod+z')
  await expect.poll(board).toMatchObject(spread)
})

test('layout guide live numeric edits form one Undo record', async () => {
  const color = { r: 1, g: 0, b: 0, a: 0.1 }
  const board = await frameWith({
    layoutGrids: [{ pattern: 'COLUMNS', count: 5, gutterSize: 20, offset: 0, visible: true, color }]
  })
  const columns = async () => (await board()).layoutGrids[0].count
  const { page } = editor

  // A guide is a row of the panel, as in Figma: its icon opens the settings.
  await page.locator('[data-layout-guide] [data-property="layout-guide-settings"]').first().click()
  const count = page.getByRole('spinbutton', { name: 'Count', exact: true })
  await count.dblclick()
  await count.fill('12')
  await count.fill('18')
  await count.press('Enter')
  await expect.poll(columns).toBe(18)

  await page.getByRole('heading', { name: 'Layout guide', exact: true }).click()
  await editor.press('Mod+z')
  await expect.poll(columns).toBe(5)
})
