import { expect, test } from '@playwright/test'

import { useEditor } from '#tests/helpers/editor/session'
import { VariablesDesk } from '#tests/helpers/editor/variables'

const editor = useEditor()
const desk = new VariablesDesk(editor)

/** A design token file: a background, a surface that points at it, and a spacing in rem. */
function tokenFile(name: string, background: string) {
  const tokens = {
    color: {
      $type: 'color',
      background: { $value: background },
      surface: { $value: '{color.background}' }
    },
    space: { md: { $type: 'dimension', $value: { value: 1, unit: 'rem' } } }
  }
  return { name, mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(tokens)) }
}

test('design token files import as a collection with a mode per file', async () => {
  const { page } = editor
  await desk.open()
  const chooser = page.waitForEvent('filechooser')
  await desk.dialog.getByTestId('variables-import-tokens').click()
  const files = [
    tokenFile('Light.tokens.json', '#ffffff'),
    tokenFile('Dark.tokens.json', '#09090b')
  ]
  await (await chooser).setFiles(files)

  const review = page.getByTestId('variables-import-dialog')
  await expect(review.getByTestId('variables-import-summary')).toHaveText(
    '3 new, 0 updated, 0 skipped'
  )
  await review.getByTestId('variables-import-confirm').click()
  await expect(review).toBeHidden()
  await expect(desk.rows()).toHaveCount(3)

  await desk.showCode()
  await expect(desk.stylesheet).toContainText('--spacing-md: 1rem')
  await expect(desk.stylesheet).toContainText(/--color-background: #ffffff/i)
  // Each file is a mode: the second one's value goes under its condition.
  await expect(desk.stylesheet).toContainText(/="dark"\][^}]*--color-background: #09090b/i)

  // The whole import is one step on the document's history.
  await desk.rows().first().click()
  await editor.press('Mod+z')
  await expect(desk.rows()).toHaveCount(0)
})
