import { afterEach, beforeEach, describe, expect, test } from 'bun:test'

import { createMemoryRecoveryStore } from '@/app/document/recovery/memory'
import { getRecoveryStore, resetRecoveryStoreForTests } from '@/app/document/recovery/store'
import type { RecoveryStore } from '@/app/document/recovery/types'
import { createEditorStore } from '@/app/editor/session'
import { deleteDraft, listDrafts, restoreDeletedDraft } from '@/app/home/drafts'
import { closeTab, createTab, getTabsSnapshot } from '@/app/tabs'

async function forgetDocuments() {
  for (const tab of getTabsSnapshot()) await closeTab(tab.id, 'discard')
  await getRecoveryStore().clear()
}

// Files that run earlier can leave a tab open, and its recovery snapshot would show up here.
// Their documents can also still be waiting to snapshot: each test gets a recovery store of
// its own, which those documents, holding the store they were made with, never write to. The
// store in use before comes back after, so files that run later find what they expect.
let previousStore: RecoveryStore | null = null
beforeEach(async () => {
  await forgetDocuments()
  previousStore = getRecoveryStore()
  resetRecoveryStoreForTests(createMemoryRecoveryStore())
})
afterEach(async () => {
  await forgetDocuments()
  resetRecoveryStoreForTests(previousStore ?? undefined)
  previousStore = null
})

const bytes = new Uint8Array([1, 2, 3])

describe('drafts on Home', () => {
  test('lists documents recovery keeps that have no file, the last changed first', async () => {
    const store = getRecoveryStore()
    await store.write({ id: 'older', documentName: 'Older', figBytes: bytes })
    await store.write({
      id: 'poster',
      documentName: 'Poster',
      figBytes: bytes,
      sourcePath: '/p.fig'
    })
    await Bun.sleep(5)
    await store.write({ id: 'newer', documentName: 'Newer', figBytes: bytes })

    const drafts = await listDrafts()
    expect(drafts.map((draft) => [draft.name, draft.snapshotId])).toEqual([
      ['Newer', 'newer'],
      ['Older', 'older']
    ])
  })

  test('lists an open document with edits and no file once, as its tab', async () => {
    const editor = createEditorStore()
    const tab = createTab(editor)
    editor.setPageColor({ r: 0.5, g: 0.5, b: 0.5, a: 1 })
    await editor.persistRecoveryNow()

    const drafts = await listDrafts()
    expect(drafts).toHaveLength(1)
    expect(drafts[0]?.tabId).toBe(tab.id)
    expect(drafts[0]?.snapshotId).toBeUndefined()
  })

  test('leaves out an open document that has a file', async () => {
    const editor = createEditorStore()
    createTab(editor)
    editor.setPlannedFilePath('/documents/poster.fig')
    editor.setPageColor({ r: 0.5, g: 0.5, b: 0.5, a: 1 })
    expect(await listDrafts()).toEqual([])
  })

  test('deleting a kept draft removes its recovery data, and undo puts it back', async () => {
    await getRecoveryStore().write({
      id: 'kept',
      documentName: 'Kept',
      figBytes: bytes
    })
    const [draft] = await listDrafts()
    if (!draft) throw new Error('No draft')

    const deleted = await deleteDraft(draft)
    expect(await listDrafts()).toEqual([])
    expect(await getRecoveryStore().read('kept')).toBeNull()

    if (!deleted) throw new Error('Nothing deleted')
    await restoreDeletedDraft(deleted)
    const restored = await getRecoveryStore().read('kept')
    expect(restored?.documentName).toBe('Kept')
    expect([...(restored?.figBytes ?? [])]).toEqual([...bytes])
  })

  test('leaves a draft open in a tab to its tab', async () => {
    const editor = createEditorStore()
    createTab(editor)
    editor.setPageColor({ r: 0.5, g: 0.5, b: 0.5, a: 1 })
    await editor.persistRecoveryNow()
    const [draft] = await listDrafts()
    if (!draft) throw new Error('No draft')
    expect(await deleteDraft(draft)).toBeNull()
    expect(await listDrafts()).toHaveLength(1)
  })
})
