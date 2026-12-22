import { expect, test, useEditorSetup } from '#tests/e2e/fixtures'
import { expectDefined } from '#tests/helpers/assert'

const editor = useEditorSetup()

async function pickLayout(testId: string) {
  await editor.page.getByTestId('workspace-layout-menu').click()
  await editor.page.getByTestId(testId).click()
}

test.afterEach(async () => {
  await editor.page.keyboard.press('Escape')
  await pickLayout('workspace-layout-reset')
})

test('dragging the toolbar grip puts it on the nearest canvas edge', async () => {
  const dock = editor.page.getByTestId('toolbar-dock')
  await expect(dock).toHaveAttribute('data-edge', 'bottom')

  const grip = expectDefined(
    await editor.page.getByTestId('toolbar-grip').boundingBox(),
    'toolbar grip bounds'
  )
  const canvas = expectDefined(await editor.canvas.canvas.boundingBox(), 'canvas bounds')
  await editor.page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2)
  await editor.page.mouse.down()
  await editor.page.mouse.move(canvas.x + 40, canvas.y + canvas.height / 2, { steps: 12 })
  await editor.page.mouse.up()

  await expect(dock).toHaveAttribute('data-edge', 'left')
  await expect(editor.page.getByTestId('toolbar')).toHaveAttribute('data-orientation', 'vertical')
  editor.canvas.assertNoErrors()
})

test('a side panel floats, hides, and comes back from the rail', async () => {
  await pickLayout('workspace-layout-left-floating')
  const floating = editor.page.getByTestId('floating-panel-left')
  await expect(floating).toBeVisible()
  await expect(floating.getByTestId('layers-panel')).toBeVisible()
  await expect(editor.page.getByTestId('left-splitter-handle')).toHaveCount(0)

  await editor.page.getByTestId('floating-panel-left-hide').click()
  await expect(editor.page.getByTestId('layers-panel')).toHaveCount(0)

  await editor.page.getByTestId('left-panel-layers-tab').click()
  await expect(editor.page.getByTestId('layers-panel')).toBeVisible()
  await expect(editor.page.getByTestId('left-splitter-handle')).toBeVisible()
  editor.canvas.assertNoErrors()
})

test('the full-screen canvas shows the properties only with a selection', async () => {
  await editor.page.keyboard.press('Escape')
  await editor.page.keyboard.press('ControlOrMeta+Shift+Backslash')
  await expect(editor.page.getByTestId('editor-islands')).toBeVisible()
  await expect(editor.page.getByTestId('island-properties')).toHaveCount(0)

  // Pinned from the card itself, the properties stay once nothing is selected.
  await editor.canvas.drawRect(200, 200, 100, 80)
  await editor.page.getByTestId('islands-keep-properties').click()
  await editor.page.keyboard.press('Escape')
  await expect(editor.page.getByTestId('island-properties')).toBeVisible()
  await editor.page.getByTestId('islands-keep-properties').click()
  await expect(editor.page.getByTestId('island-properties')).toHaveCount(0)

  await editor.page.keyboard.press('ControlOrMeta+Shift+Backslash')
  await expect(editor.page.getByTestId('editor-islands')).toHaveCount(0)
  await expect(editor.page.getByTestId('properties-panel')).toBeVisible()
  editor.canvas.assertNoErrors()
})
