import { expect, test } from '@playwright/test'

import { useEditor } from '#tests/helpers/editor/session'
import { wear } from '#tests/helpers/editor/theme'

const editor = useEditor('/')

/** The background of the rulers, as the page's styles have it and as the canvas paints it. */
function rulers() {
  return editor.page.evaluate(() => ({
    token: getComputedStyle(document.documentElement).getPropertyValue('--color-ruler-bg').trim(),
    painted: window.kalka?.getStore?.().state.rulerTheme?.background ?? null
  }))
}

test('the rulers of the canvas change color with the theme', async () => {
  await wear(editor.page, 'dark')
  const dark = await rulers()
  expect(dark.painted).not.toBeNull()

  await wear(editor.page, 'light')
  await expect.poll(async () => (await rulers()).painted).not.toEqual(dark.painted)
  expect((await rulers()).token).not.toBe(dark.token)

  await wear(editor.page, 'dark')
  await expect.poll(rulers).toEqual(dark)
})
