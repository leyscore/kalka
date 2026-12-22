import type { Page } from '@playwright/test'

/**
 * Has the save dialog answer once with a real, empty file of the browser's private storage. Asked
 * again it fails, since the app would have forgotten where the document lives.
 */
export function answerSaveDialog(page: Page, name: string): Promise<void> {
  return page.evaluate(async (fileName) => {
    const folder = await navigator.storage.getDirectory()
    const file = await folder.getFileHandle(fileName, { create: true })
    window.showSaveFilePicker = async () => {
      window.showSaveFilePicker = () => Promise.reject(new Error('Asked where to save again'))
      return file
    }
  }, name)
}

/** Has the open dialog answer with a file saved there before. */
export function answerOpenDialog(page: Page, name: string): Promise<void> {
  return page.evaluate(async (fileName) => {
    const folder = await navigator.storage.getDirectory()
    const file = await folder.getFileHandle(fileName)
    window.showOpenFilePicker = async () => [file]
  }, name)
}

/** When the file was last written, and its size. */
export function savedFile(page: Page, name: string) {
  return page.evaluate(async (fileName) => {
    const folder = await navigator.storage.getDirectory()
    const { size, lastModified } = await (await folder.getFileHandle(fileName)).getFile()
    return { size, lastModified }
  }, name)
}
