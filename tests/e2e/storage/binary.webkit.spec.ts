import { expect, test } from '#tests/e2e/fixtures'

// Playwright's WebKit contexts are private, like Safari Private Browsing, where IndexedDB cannot
// store Blobs; Chromium refuses a single value over 127 MiB unless it is a Blob. Recovery
// snapshots and local documents must store in both.

const SHELF = '/src/app/storage/documents/shelf.ts'
const DOCUMENTS = '/src/app/storage/documents/index.ts'
const RECOVERY = '/src/app/document/recovery/store.ts'
const SNAPSHOT_SHELF = '/src/app/document/recovery/shelves/database.ts'

test('keeps recovery snapshots and local documents in IndexedDB', async ({ page }) => {
  await page.goto('/?test')
  const stored = await page.evaluate(
    async ([shelfPath, documentsPath, storePath, snapshotShelfPath]) => {
      const { createRecoveryStore } = await import(storePath)
      const { createDatabaseShelf: createSnapshotShelf } = await import(snapshotShelfPath)
      const { createDatabaseShelf } = await import(shelfPath)
      const { LocalDocuments } = await import(documentsPath)
      const id = 'binary-probe'
      const bytes = new Uint8Array([1, 2, 3, 4])
      const numbers = (kept: Uint8Array | null | undefined) => (kept ? [...kept] : null)

      const recovery = createRecoveryStore(createSnapshotShelf())
      await recovery.write({ id, documentName: 'Probe', figBytes: bytes })
      const snapshot = await recovery.read(id)
      await recovery.remove(id)

      const documents = new LocalDocuments(createDatabaseShelf())
      await documents.keep({ id, providerId: 'local', name: 'Probe', file: bytes, picture: bytes })
      await documents.keepPicture(id, new Uint8Array([5, 6]))
      const file = numbers(await documents.file(id))
      const picture = numbers(await documents.picture(id))
      await documents.remove([id])
      return { snapshot: numbers(snapshot?.figBytes), file, picture }
    },
    [SHELF, DOCUMENTS, RECOVERY, SNAPSHOT_SHELF] as const
  )
  expect(stored).toEqual({ snapshot: [1, 2, 3, 4], file: [1, 2, 3, 4], picture: [5, 6] })
})

test('keeps a local document over 127 MiB in IndexedDB', async ({ page }) => {
  await page.goto('/?test')
  const stored = await page.evaluate(
    async ([shelfPath, documentsPath]) => {
      const { createDatabaseShelf } = await import(shelfPath)
      const { LocalDocuments } = await import(documentsPath)
      const large = new Uint8Array(140 * 1024 * 1024)
      large[large.length - 1] = 7

      const documents = new LocalDocuments(createDatabaseShelf())
      await documents.keep({ id: 'large-probe', providerId: 'local', name: 'Large', file: large })
      const file: Uint8Array | null = await documents.file('large-probe')
      await documents.remove(['large-probe'])
      return file && { length: file.length, last: file.at(-1) }
    },
    [SHELF, DOCUMENTS] as const
  )
  expect(stored).toEqual({ length: 140 * 1024 * 1024, last: 7 })
})
