import { expect, test, useEditorSetup } from '#tests/e2e/fixtures'
import { CodePanel } from '#tests/helpers/code-panel'
import { editorStore } from '#tests/helpers/editor/store'

test.use({ viewport: { width: 390, height: 844 } })

const editor = useEditorSetup()

test('mobile Code drawer mounts one live editor only while open', async () => {
  const store = await editorStore(editor.page)
  await store.evaluate((document) =>
    document.select([document.createShape('FRAME', 0, 0, 100, 100)])
  )
  const toggle = editor.page.getByTestId('mobile-ribbon-code')
  const { root, editor: code, content } = new CodePanel(editor.page)

  await toggle.click()
  await expect(root).toBeVisible()
  await expect(root.locator(code)).toHaveCount(1)
  await expect(code.locator('.cm-lineNumbers')).toBeVisible()
  // Whichever language the drawer opens on, it gives the frame's size.
  await expect(content).toContainText('100px')

  await toggle.click()
  await expect.poll(() => store.evaluate(({ state }) => state.mobileDrawerSnap)).toBe('closed')
})
