import { test as base, expect } from '@playwright/test'

import { browserHolding, PAST_THE_WELCOME, PREFERENCES } from '#tests/helpers/editor/browser-state'
import { OpenDocuments } from '#tests/helpers/editor/documents'
import { openEditor } from '#tests/helpers/editor/session'

/** The documents of a window whose only one holds a shape that no file has. */
const test = base.extend<{ documents: OpenDocuments }>({
  documents: async ({ page }, use) => {
    const editor = await openEditor(page, '/')
    await editor.draw('r', 100, 100, 100, 100)
    const documents = new OpenDocuments(page)
    await expect(documents.unsaved()).toBeVisible()
    await use(documents)
  }
})

// With recovery on, a draft closes without a question and waits on Home. Without it, closing
// would lose the work, so Kalka asks.
test.use({
  storageState: browserHolding({
    [PREFERENCES]: {
      onboarding: { ...PAST_THE_WELCOME.onboarding, aiSetup: 'done' },
      recovery: { enabled: false }
    }
  })
})

test('Cancel keeps the document and its unsaved work, even after a recovery copy', async ({
  page,
  documents
}) => {
  await page.evaluate(() => window.kalka?.getStore?.()?.persistRecoveryNow())
  await documents.close()
  await expect(documents.question.getByRole('button', { name: 'Save', exact: true })).toBeFocused()

  await documents.answer('Cancel')
  await expect(documents.unsaved()).toBeVisible()
  expect(await page.evaluate(() => window.kalka?.getStore?.()?.hasUnsavedChanges())).toBe(true)
})

test('Tab stays among the answers and Escape cancels the close', async ({ page, documents }) => {
  await documents.close()
  const answers = documents.question.getByRole('button')
  const held = answers.and(page.locator(':focus'))
  await expect(held).toHaveCount(1)
  // Once around and one more.
  for (let left = await answers.count(); left >= 0; left--) {
    await page.keyboard.press('Tab')
    await expect(held).toHaveCount(1)
  }

  await page.keyboard.press('Escape')
  await expect(documents.question).toBeHidden()
  await expect(documents.unsaved()).toBeVisible()
})

test('Don’t Save closes the document and leaves Home', async ({ documents }) => {
  await documents.close()
  await documents.answer('Don’t Save')
  await expect(documents.home).toBeVisible()
  await expect(documents.all).toHaveCount(0)
})

for (const way of ['Return', 'a click'] as const) {
  test(`${way} on Save asks for a file, and turning that down keeps the document open`, async ({
    page,
    documents
  }) => {
    await documents.close()
    await expect(
      documents.question.getByRole('button', { name: 'Save', exact: true })
    ).toBeFocused()
    // In place before the answer: a key can overtake a script still on its way to the page.
    const picker = await page.evaluateHandle(() => {
      const { promise, resolve } = Promise.withResolvers<string | undefined>()
      window.showSaveFilePicker = (options) => {
        resolve(options?.suggestedName)
        return Promise.reject(new DOMException('Turned down', 'AbortError'))
      }
      return { asked: promise }
    })
    if (way === 'Return') await page.keyboard.press('Enter')
    else await documents.answer('Save')

    expect(await picker.evaluate(({ asked }) => asked)).toMatch(/^Untitled/)
    await expect(documents.question).toBeHidden()
    // It is still there to be closed, and still unsaved.
    await documents.close()
    await documents.answer('Cancel')
    await expect(documents.unsaved()).toBeVisible()
  })
}

test('Save downloads the document, then closes it, in a browser that cannot write files', async ({
  page,
  documents
}) => {
  await page.evaluate(() => {
    window.showSaveFilePicker = undefined
  })
  page.once('dialog', (naming) => naming.accept('Saved-before-close.fig'))
  const download = page.waitForEvent('download')
  await documents.close()
  await documents.answer('Save')

  expect((await download).suggestedFilename()).toBe('Saved-before-close.fig')
  await expect(documents.home).toBeVisible()
  await expect(documents.all).toHaveCount(0)
})

test('reloading the page warns that unsaved work would go', async ({ page, documents }) => {
  const warned = page.waitForEvent('dialog')
  const reload = page.evaluate(() => window.location.reload())
  const warning = await warned
  expect(warning.type()).toBe('beforeunload')

  await warning.dismiss()
  await reload
  await expect(documents.unsaved()).toBeVisible()
})
