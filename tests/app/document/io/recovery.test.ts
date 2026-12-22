import { afterEach, describe, expect, test } from 'bun:test'

import { getRecoveryStore } from '@/app/document/recovery/store'
import { createEditorStore } from '@/app/editor/session'

import { memoryFileSystem } from '#tests/helpers/tauri/memory-fs'
import { clearTauriMocks } from '#tests/helpers/tauri/mocks'

const stores: ReturnType<typeof createEditorStore>[] = []
afterEach(async () => {
  for (const store of stores.splice(0)) store.preparationController.dispose()
  await getRecoveryStore().clear()
  await clearTauriMocks()
})

async function snapshotIds(): Promise<string[]> {
  return (await getRecoveryStore().list()).map((snapshot) => snapshot.id)
}

describe('document recovery', () => {
  test('keeps a snapshot of unsaved changes', async () => {
    const store = createEditorStore()
    stores.push(store)
    store.setPageColor({ r: 0.5, g: 0.5, b: 0.5, a: 1 })
    await store.persistRecoveryNow()
    expect(await snapshotIds()).toContain(store.getRecoveryId())
  })

  test('keeps a snapshot of a saved file whose unsaved changes autosave does not cover', async () => {
    const store = createEditorStore()
    stores.push(store)
    store.setPlannedFilePath('/documents/poster.fig')
    store.state.autosaveEnabled = false
    store.setPageColor({ r: 0.5, g: 0.5, b: 0.5, a: 1 })
    await store.persistRecoveryNow()
    expect(await snapshotIds()).toContain(store.getRecoveryId())
  })

  test('remembers the file a snapshot belongs to', async () => {
    const store = createEditorStore()
    stores.push(store)
    store.setPlannedFilePath('/documents/poster.fig')
    store.setPageColor({ r: 0.5, g: 0.5, b: 0.5, a: 1 })
    await store.persistRecoveryNow()
    const [snapshot] = await getRecoveryStore().list()
    expect(snapshot?.sourcePath).toBe('/documents/poster.fig')
  })

  test('keeps no path for a Kalka folder, which a snapshot cannot be saved back to', async () => {
    const store = createEditorStore()
    stores.push(store)
    store.setPlannedFilePath('/documents/poster')
    store.state.autosaveEnabled = false
    store.setPageColor({ r: 0.5, g: 0.5, b: 0.5, a: 1 })
    await store.persistRecoveryNow()
    const [snapshot] = await getRecoveryStore().list()
    expect(snapshot?.sourcePath).toBeUndefined()
  })

  test('leaves a saved file to autosave when autosave is on', async () => {
    await memoryFileSystem()
    const store = createEditorStore()
    stores.push(store)
    store.setPlannedFilePath('/documents/poster.fig')
    store.state.autosaveEnabled = true
    store.setPageColor({ r: 0.5, g: 0.5, b: 0.5, a: 1 })
    await store.persistRecoveryNow()
    expect(await snapshotIds()).not.toContain(store.getRecoveryId())
  })

  test('keeps a snapshot of a file from a link, which autosave cannot write', async () => {
    const store = createEditorStore()
    stores.push(store)
    store.setDocumentSource({
      fileName: 'poster.fig',
      format: 'fig',
      path: 'https://example.com/poster.fig'
    })
    store.state.autosaveEnabled = true
    store.setPageColor({ r: 0.5, g: 0.5, b: 0.5, a: 1 })
    await store.persistRecoveryNow()
    expect(await snapshotIds()).toContain(store.getRecoveryId())
  })

  test('has nothing to recover once the document is marked saved', async () => {
    const store = createEditorStore()
    stores.push(store)
    store.setPageColor({ r: 0.5, g: 0.5, b: 0.5, a: 1 })
    store.markDocumentSaved()
    await store.persistRecoveryNow()
    expect(await snapshotIds()).not.toContain(store.getRecoveryId())
  })
})
