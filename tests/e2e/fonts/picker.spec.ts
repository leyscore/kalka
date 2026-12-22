import { expect, test, type Page } from '@playwright/test'

import { openEditor, type EditorSession } from '#tests/helpers/editor/session'
import { textLayer } from '#tests/helpers/editor/text'
import { mockGoogleFonts } from '#tests/helpers/fonts/google'

/** What a browser answers when the app asks for the fonts of the computer. */
type LocalFonts = readonly string[] | 'refused' | 'unknown to the browser'

test('a font of the computer is found and given to the text, without asking the web', async ({
  page
}) => {
  const web = await mockGoogleFonts(page)
  await answerLocalFonts(page, ['Inter', 'Kalka Local Font'])
  const { editor, text } = await openOnText(page)

  await lookFor(page, 'Kalka Local Font')
  await offered(page, 'Kalka Local Font').click()

  await expect(page.getByTestId('font-picker-trigger')).toContainText('Kalka Local Font')
  await expect.poll(async () => (await editor.layer(text)).fontFamily).toBe('Kalka Local Font')
  expect(web.counts.metadata).toBe(0)
})

const WITHOUT: { local: Exclude<LocalFonts, readonly string[]>; web?: string[] }[] = [
  { local: 'unknown to the browser' },
  { local: 'refused' },
  { local: 'unknown to the browser', web: [] }
]

for (const { local, web } of WITHOUT) {
  const online = web ? 'and no font online' : 'and online fonts not asked for'
  test(`the fonts of the app stay there with local fonts ${local} ${online}`, async ({ page }) => {
    const google = await mockGoogleFonts(page, web)
    await answerLocalFonts(page, local)
    await openOnText(page)

    await lookFor(page, 'Inter')
    await expect(offered(page, /^Interbundled$/)).toBeVisible()
    await expect(offered(page, 'Kalka Google Font')).toHaveCount(0)
    expect(google.counts.metadata).toBe(0)
  })
}

/** Decides, before the app loads, what it learns about the fonts of the computer. */
async function answerLocalFonts(page: Page, fonts: LocalFonts): Promise<void> {
  await page.addInitScript((answer) => {
    if (answer === 'unknown to the browser') {
      Reflect.deleteProperty(window, 'queryLocalFonts')
      return
    }
    const face = (family: string) => ({
      family,
      style: 'Regular',
      fullName: `${family} Regular`,
      postscriptName: `${family.replaceAll(' ', '')}-Regular`
    })
    const queryLocalFonts = () =>
      typeof answer === 'string'
        ? Promise.reject(new Error(answer))
        : Promise.resolve(answer.map(face))
    Object.defineProperty(window, 'queryLocalFonts', { configurable: true, value: queryLocalFonts })
  }, fonts)
}

/** Opens the app with a text selected, so that its Typography shows. */
async function openOnText(page: Page): Promise<{ editor: EditorSession; text: string }> {
  const editor = await openEditor(page, '/')
  const { Sample: text } = await editor.arrange([textLayer('Font picker', { name: 'Sample' })])
  await editor.select(text)
  return { editor, text }
}

async function lookFor(page: Page, name: string): Promise<void> {
  await page.getByTestId('font-picker-trigger').click()
  await page.getByRole('combobox', { name: 'Search fonts…' }).fill(name)
}

function offered(page: Page, name: string | RegExp) {
  return page.getByTestId('font-picker-item').filter({ hasText: name })
}
