import { expect, test } from '@playwright/test'

import { ClipboardDesk } from '#tests/helpers/editor/clipboard'
import { box } from '#tests/helpers/editor/layout'
import { solidPaint } from '#tests/helpers/editor/paint'
import { useEditor } from '#tests/helpers/editor/session'
import { openAppMenu } from '#tests/helpers/menu'

const editor = useEditor()
const clipboard = new ClipboardDesk(editor)

test.beforeAll(() => clipboard.allow())

async function chooseInEditMenu(command: RegExp) {
  const menu = await openAppMenu(editor.page, 'Edit')
  await menu.getByRole('menuitem', { name: command }).click()
}

test('browser menu copy writes rich and plain Kalka clipboard formats', async () => {
  const drawn = await editor.draw('r', 100, 100, 120, 80)
  // The name goes on with the shortcut, which tells Copy from Copy as and Copy properties.
  const formats = await clipboard.afterCopying(() => chooseInEditMenu(/^Copy\s+(?:⌘|Ctrl)/))

  expect(formats['text/html']).toContain('data-buffer="&lt;!--(figma)')
  expect(formats['text/plain']).toBe(drawn.name)

  await chooseInEditMenu(/^Paste\s+(?:⌘|Ctrl)/)
  await expect.poll(async () => (await editor.layers()).length).toBe(2)
})

test('properties copied here paste here after the system clipboard lost them', async () => {
  const red = solidPaint(1, 0, 0)
  const { Source, Target } = await editor.arrange([
    { ...box('Source', 80, 80, 100, 100), fills: [red] },
    box('Target', 80, 80, 240, 100)
  ])
  await editor.select(Source)
  await chooseInEditMenu(/^Copy properties/)
  await expect(editor.page.getByText('Copied properties.').first()).toBeVisible()
  // Another app copies something else, or the browser refused the write.
  await editor.page.evaluate(() => navigator.clipboard.writeText('plain words'))

  await editor.select(Target)
  await chooseInEditMenu(/^Paste properties/)
  await expect.poll(async () => (await editor.layer(Target)).fills).toMatchObject([red])
})
