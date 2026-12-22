import { afterEach, describe, expect, test } from 'bun:test'

import { createEditorStore } from '@/app/editor/session'

import { memoryFileSystem } from '#tests/helpers/tauri/memory-fs'
import { clearTauriMocks } from '#tests/helpers/tauri/mocks'

const stores: ReturnType<typeof createEditorStore>[] = []
afterEach(async () => {
  for (const store of stores.splice(0)) store.dispose()
  Reflect.deleteProperty(globalThis, 'prompt')
  await clearTauriMocks()
})

describe('Save As', () => {
  test('keeps the place, name and format the document had when the write fails', async () => {
    const store = createEditorStore()
    stores.push(store)
    store.setPlannedFilePath('/work/poster.fig')
    store.state.documentName = 'poster'
    // The person names a .kalka copy; without a page to download into, the write fails.
    Object.assign(globalThis, { prompt: () => 'Copy.kalka' })

    await expect(store.saveFigFileAs()).rejects.toThrow()
    expect(store.state.documentName).toBe('poster')
    expect(store.getDocumentFilePath()).toBe('/work/poster.fig')
  })

  test('saves nothing when the person cancels', async () => {
    const store = createEditorStore()
    stores.push(store)
    store.setPlannedFilePath('/work/poster.fig')
    Object.assign(globalThis, { prompt: () => null })
    expect(await store.saveFigFileAs()).toBe(false)
    expect(store.getDocumentFilePath()).toBe('/work/poster.fig')
  })

  test('each file gets its own format when a save of the old one is still under way', async () => {
    const files = await memoryFileSystem()
    const store = createEditorStore()
    stores.push(store)
    store.setPlannedFilePath('/work/poster.fig')
    const saving = store.saveFigFile()
    const savingAs = store.saveFigFileToPath('/work/poster.kalka')
    expect(await Promise.all([saving, savingAs])).toEqual([true, true])
    const first = [...files].map(
      ([path, bytes]) => [path, new TextDecoder().decode(bytes)] as const
    )
    const isKalka = Object.fromEntries(
      first.map(([path, text]) => [path, text.includes('project.json')])
    )
    expect(isKalka).toEqual({ '/work/poster.fig': false, '/work/poster.kalka': true })
  })
})
