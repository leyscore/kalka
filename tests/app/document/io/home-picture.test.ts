import { afterEach, expect, test } from 'bun:test'

import { loadRecentFileThumbnail } from '@/app/recent-files'

import { documentsPerTest } from '#tests/helpers/editor/stores'
import { memoryFileSystem } from '#tests/helpers/tauri/memory-fs'
import { clearTauriMocks } from '#tests/helpers/tauri/mocks'

const openDocument = documentsPerTest()
afterEach(clearTauriMocks)

const PICTURE = new Uint8Array([137, 80, 78, 71])

/** The picture Home finds, given a moment: it is drawn after the save, which does not wait. */
async function pictureOf(path: string): Promise<Uint8Array | null> {
  for (let tries = 0; tries < 50; tries++) {
    const picture = await loadRecentFileThumbnail(path)
    if (picture) return picture
    await Bun.sleep(10)
  }
  return null
}

function drawnDocument() {
  const store = openDocument()
  store.graph.createNode('RECTANGLE', store.state.currentPageId, { width: 80, height: 40 })
  return store
}

test('Home has a picture of a document saved as a Kalka folder', async () => {
  await memoryFileSystem({}, [], PICTURE)
  expect(await drawnDocument().saveKalkaFolderToPath('/work/shop')).toBe(true)
  expect(await pictureOf('/work/shop')).toEqual(PICTURE)
})

test('Home has a picture of a document saved as a .kalka file', async () => {
  await memoryFileSystem({}, [], PICTURE)
  expect(await drawnDocument().saveFigFileToPath('/work/shop.kalka')).toBe(true)
  expect(await pictureOf('/work/shop.kalka')).toEqual(PICTURE)
})

test('an empty document has no picture, and saves all the same', async () => {
  await memoryFileSystem({}, [], PICTURE)
  expect(await openDocument().saveKalkaFolderToPath('/work/empty')).toBe(true)
  await Bun.sleep(50)
  expect(await loadRecentFileThumbnail('/work/empty')).toBeNull()
})
