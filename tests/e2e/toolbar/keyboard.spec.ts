import { expect, test } from '@playwright/test'

import { openEditor } from '#tests/helpers/open-editor'

test('toolbar arrows move focus without selecting a tool', async ({ page }) => {
  const canvas = await openEditor(page)
  const activeTool = () => page.evaluate(() => window.kalka?.getStore?.().state.activeTool)
  const toolbar = page.getByTestId('toolbar')
  await expect(toolbar).toHaveAttribute('role', 'toolbar')
  const buttons = toolbar.getByRole('button')
  const [first, second, last] = [buttons.first(), buttons.nth(1), buttons.last()]
  const toolBefore = await activeTool()

  await first.focus()
  const moves = [
    { from: first, key: 'ArrowRight', to: second },
    { from: second, key: 'End', to: last },
    { from: last, key: 'Home', to: first }
  ]
  for (const { from, key, to } of moves) {
    await from.press(key)
    await expect(to, `${key} moves focus`).toBeFocused()
    expect(await activeTool()).toBe(toolBefore)
  }
  canvas.assertNoErrors()
})
