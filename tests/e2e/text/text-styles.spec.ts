import { expect, test } from '@playwright/test'

import { place } from '#tests/helpers/editor/layout'
import { useEditor } from '#tests/helpers/editor/session'
import { TextDesk, textLayer } from '#tests/helpers/editor/text'

const editor = useEditor('/')
const desk = new TextDesk(editor)
let ids: Record<string, string> = {}

/** A 48 px title and a 16 px one in the same frame. */
test.beforeEach(async () => {
  const hug = { width: 400, textAutoResize: 'HEIGHT' } as const
  ids = await editor.arrange([
    {
      type: 'FRAME',
      name: 'Board',
      ...place(0, 0, 600, 400),
      holds: [
        textLayer('Title', { ...hug, x: 40, y: 40, fontSize: 48 }),
        textLayer('Other', { ...hug, x: 40, y: 160, fontSize: 16 })
      ]
    }
  ])
})

const sizes = async () =>
  Promise.all([ids.Title, ids.Other].map(async (id) => (await editor.layer(id)).fontSize))

/** Names the title's look as a style, from the panel. A style outlives the test, so each has its own. */
async function nameStyle(name: string) {
  const { page } = editor
  await editor.select(ids.Title)
  await page.getByTestId('text-style-picker').click()
  await page.getByTestId('text-style-create').click()
  await page.getByTestId('text-style-name').fill(name)
  await page.getByTestId('text-style-create-submit').click()
  await expect(page.getByTestId('applied-text-style')).toContainText(name)
}

async function applyToOther(name: string) {
  await editor.select(ids.Other)
  await editor.page.getByTestId('text-style-picker').click()
  const styles = editor.page.getByTestId('text-style-picker-content')
  await expect(styles).toContainText(name.split('/')[0])
  await styles.locator(`[data-text-style="${name}"]`).click()
}

test('creates a text style from a heading and applies it to another text', async () => {
  await nameStyle('Heading/H1')
  const { textStyleId } = await editor.layer(ids.Title)
  expect(textStyleId).toBeTruthy()

  await applyToOther('Heading/H1')
  await expect.poll(() => editor.layer(ids.Other)).toMatchObject({ fontSize: 48, textStyleId })
})

test('editing the style updates every text that uses it, in one undo step', async () => {
  await nameStyle('Banner/Large')
  await applyToOther('Banner/Large')
  await editor.page.getByTestId('text-style-edit').click()
  await desk.setNumber('Font size', '64', editor.page.getByTestId('text-style-editor'))
  await expect.poll(sizes).toEqual([64, 64])

  await editor.press('Escape', 'Mod+z')
  await expect.poll(sizes).toEqual([48, 48])
})

test('lists the style in Local styles when nothing is selected, and deletes it', async () => {
  await nameStyle('Quote/Short')
  await editor.click(700, 600)
  await expect.poll(() => editor.selection()).toEqual([])

  const local = editor.page.getByTestId('local-styles')
  const row = local.locator('[data-local-text-style="Quote/Short"]')
  await row.hover()
  await row.locator('..').getByTestId('text-style-actions').click()
  await editor.page.getByRole('menuitem', { name: 'Delete style' }).click()
  await expect(row).toHaveCount(0)
  expect(await editor.layer(ids.Title)).toMatchObject({ fontSize: 48, textStyleId: null })
})
