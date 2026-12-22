import { expect, test } from '@playwright/test'

import type * as Shelves from '@/app/storage/documents'
import type * as Shelf from '@/app/storage/documents/shelf'

// Browsers do not agree on what their database takes. WebKit refuses Blobs in a private window,
// which is what Playwright opens; Chromium refuses anything over 127 MiB that is not a Blob. What
// people have open must be kept in both.

const MIB = 1024 * 1024
const BYTES = [1, 2, 3, 4]

test.beforeEach(({ page }) => page.goto('/?test').then(() => undefined))

test('a draft to recover is given back as it was', async ({ page }) => {
  const kept = await page.evaluate(async (bytes) => {
    const folder = '/src/app/document/recovery'
    const { createRecoveryStore } = await import(`${folder}/store.ts`)
    const { createDatabaseShelf } = await import(`${folder}/shelves/database.ts`)
    const drafts = createRecoveryStore(createDatabaseShelf())
    await drafts.write({ id: 'draft', documentName: 'Draft', figBytes: new Uint8Array(bytes) })
    const draft = await drafts.read('draft')
    await drafts.remove('draft')
    return draft && Array.from(draft.figBytes as Uint8Array)
  }, BYTES)
  expect(kept).toEqual(BYTES)
})

for (const { what, size, picture } of [
  { what: 'a small document with its picture', size: 4, picture: [5, 6] },
  { what: 'a document of 140 MiB', size: 140 * MIB, picture: null }
]) {
  test(`${what} is given back as it was`, async ({ page }) => {
    const kept = await page.evaluate(
      async ([length, drawn]) => {
        const paths = ['/src/app/storage/documents/index.ts', '/src/app/storage/documents/shelf.ts']
        const [{ LocalDocuments }, { createDatabaseShelf }]: [typeof Shelves, typeof Shelf] =
          await Promise.all([import(paths[0]), import(paths[1])])
        const documents = new LocalDocuments(createDatabaseShelf())
        const id = 'document'
        const file = new Uint8Array(length)
        file.set([7, 8], length - 2)

        await documents.keep({
          id,
          providerId: 'local',
          name: 'Document',
          file,
          ...(drawn && { picture: file })
        })
        if (drawn) await documents.keepPicture(id, new Uint8Array(drawn))
        const back = await documents.file(id)
        const seen = drawn && (await documents.picture(id))
        await documents.remove([id])
        return {
          size: back?.length,
          end: Array.from(back?.slice(-2) ?? []),
          picture: seen && Array.from(seen),
          left: await documents.file(id)
        }
      },
      [size, picture] as const
    )
    // Once removed, nothing of it is left.
    expect(kept).toEqual({ size, end: [7, 8], picture, left: null })
  })
}
