import { expect, test, type Page } from '@playwright/test'

import { EditorSession, useEditor } from '#tests/helpers/editor/session'
import { openAppMenu } from '#tests/helpers/menu'

const editor = useEditor('/')

/** Longer than the pause autosave waits for after the last edit. */
const AUTOSAVE_PAUSE = 4_000

const unsaved = () =>
  editor.page.evaluate(() => window.kalka?.getStore?.()?.hasUnsavedChanges() ?? false)

async function turnAutosaveOn(page: Page) {
  const file = await openAppMenu(page, 'File')
  await file.getByRole('menuitemcheckbox', { name: /auto.?save/i }).click()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('menu')).toHaveCount(0)
}

/** Has the save dialog answer with a real, empty file of the browser's private storage. */
async function chooseFileInSaveDialog(name: string) {
  await editor.page.evaluate(async (fileName) => {
    const folder = await navigator.storage.getDirectory()
    const file = await folder.getFileHandle(fileName, { create: true })
    window.showSaveFilePicker = async () => {
      // A second question would mean the app forgot where the document lives.
      window.showSaveFilePicker = () => Promise.reject(new Error('Asked where to save again'))
      return file
    }
  }, name)
}

/** When the file was last written, and its size. */
function savedFile(name: string) {
  return editor.page.evaluate(async (fileName) => {
    const folder = await navigator.storage.getDirectory()
    const { size, lastModified } = await (await folder.getFileHandle(fileName)).getFile()
    return { size, lastModified }
  }, name)
}

test('autosave triggers after scene changes with a file handle', async () => {
  test.setTimeout(45_000)
  await chooseFileInSaveDialog('Landing.fig')
  await editor.press('Mod+Shift+s')
  await expect
    .poll(async () => (await savedFile('Landing.fig')).size, { timeout: 10_000 })
    .toBeGreaterThan(0)
  await expect.poll(unsaved).toBe(false)
  const first = await savedFile('Landing.fig')

  await turnAutosaveOn(editor.page)

  await editor.draw('r', 400, 300, 60, 60)
  expect(await unsaved()).toBe(true)
  await expect.poll(unsaved, { timeout: 15_000 }).toBe(false)
  const second = await savedFile('Landing.fig')
  expect(second.lastModified).toBeGreaterThan(first.lastModified)
  expect(second.size).toBeGreaterThan(first.size)
})

test('no autosave without file handle', async ({ browser }) => {
  test.setTimeout(30_000)
  // Its own page: the one above has a file by now.
  const page = await browser.newPage()
  const downloads: string[] = []
  page.on('download', (download) => downloads.push(download.suggestedFilename()))
  const draft = new EditorSession(page)
  await page.goto('/')
  await draft.canvas.waitForInit()
  await page.evaluate(() => Reflect.deleteProperty(window, 'showSaveFilePicker'))
  await turnAutosaveOn(page)

  await draft.draw('r', 400, 300, 50, 50)
  await page.waitForTimeout(AUTOSAVE_PAUSE)
  // Neither saved somewhere nor handed over as a download: the draft waits for the person.
  expect(await page.evaluate(() => window.kalka?.getStore?.()?.hasUnsavedChanges())).toBe(true)
  expect(downloads).toEqual([])
  draft.expectNoCrash()
  await page.close()
})
