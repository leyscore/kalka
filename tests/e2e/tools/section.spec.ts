import { expect, test, useEditorSetupWithClear } from '#tests/e2e/fixtures'

const editor = useEditorSetupWithClear('/?test')

test('draw section in full editor without browser errors', async () => {
  await editor.canvas.drawSection(100, 100, 240, 160)

  // A section's type is a menu in the design panel, beside its name.
  await expect(editor.page.getByRole('button', { name: 'Layer type' })).toBeVisible()
  await expect(editor.page.getByRole('heading', { name: 'Section 1' })).toBeVisible()
  await expect
    .poll(() => editor.page.evaluate(() => window.kalka?.getStore?.().selectedNode.value?.type))
    .toBe('SECTION')

  editor.canvas.assertNoErrors()
})
