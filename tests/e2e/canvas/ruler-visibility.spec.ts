import { expect, test } from '@playwright/test'

import { openEditor } from '#tests/helpers/editor/session'

for (const [address, had] of [
  ['/?test', true],
  ['/?test&no-rulers', false]
] as const) {
  test(`the zoom menu ${had ? 'hides and shows' : 'leaves out'} the rulers at ${address}`, async ({
    page
  }) => {
    const editor = await openEditor(page, address)
    /** The canvas with the pointer off it, which the rulers would mark. */
    const picture = async () => {
      await page.mouse.move(0, 0)
      await editor.canvas.waitForRender()
      return editor.canvas.screenshotCanvasRegion()
    }
    const toggled = async () => {
      await page.getByRole('button', { name: '100%', exact: true }).click()
      await page.getByRole('menuitem', { name: /^Rulers\b/ }).click()
      await page.keyboard.press('Escape')
      await expect(page.getByRole('menu')).toHaveCount(0)
      return picture()
    }

    const opened = await picture()
    expect((await toggled()).equals(opened)).toBe(!had)
    expect((await toggled()).equals(opened)).toBe(true)
    editor.expectNoCrash()
  })
}
