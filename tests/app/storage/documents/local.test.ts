import 'fake-indexeddb/auto'
import { describe, expect, test } from 'bun:test'

import { LocalDocuments, type DocumentToKeep } from '@/app/storage/documents'
import { createDatabaseShelf, createMemoryShelf } from '@/app/storage/documents/shelf'

const providerId = 's3-compatible'
let count = 0

function toKeep(changes: Partial<DocumentToKeep> = {}): DocumentToKeep {
  const id = `document-${++count}`
  return { id, providerId, name: 'Home', file: new Uint8Array([1, 2, 3]), ...changes }
}

describe.each([
  ['a database', createDatabaseShelf],
  ['memory', createMemoryShelf]
])('documents kept in %s', (_where, createShelf) => {
  const documents = new LocalDocuments(createShelf())

  test('come back as they were, waiting to be uploaded', async () => {
    const document = toKeep()
    const row = await documents.keep(document)
    expect(row).toMatchObject({
      name: 'Home',
      revision: 1,
      syncStatus: 'pending',
      lastSyncedAt: null,
      tombstoned: false,
      hasFig: true,
      hasThumb: false,
      figSize: 3
    })
    expect(await documents.find(document.id)).toEqual(row)
    expect(await documents.file(document.id)).toEqual(document.file)
    expect(await documents.picture(document.id)).toBeNull()
  })

  test('count their saves, even two at once', async () => {
    const document = toKeep()
    const rows = await Promise.all([
      documents.keep(document),
      documents.keep({ ...document, file: new Uint8Array([4]) })
    ])
    expect(rows.map(({ revision }) => revision)).toEqual([1, 2])
    expect((await documents.find(document.id))?.revision).toBe(2)
  })

  test('are in the workspace already when they come from it', async () => {
    const document = toKeep({ downloaded: { updatedAt: '2026-01-01' } })
    expect(await documents.keep(document)).toMatchObject({
      updatedAt: '2026-01-01',
      syncStatus: 'synced',
      lastSyncedAt: '2026-01-01',
      lastSyncError: null
    })
  })

  test('stay deleted when a save was still under way', async () => {
    const document = toKeep()
    await documents.keep(document)
    await documents.revise(document.id, () => ({ tombstoned: true }))
    expect((await documents.keep(document)).tombstoned).toBe(true)
  })

  test('keep their picture until they are given another, or none', async () => {
    const document = toKeep({ picture: new Uint8Array([7]) })
    expect((await documents.keep(document)).hasThumb).toBe(true)
    expect((await documents.keep({ ...document, picture: null })).hasThumb).toBe(true)
    await documents.keepPicture(document.id, new Uint8Array([8]))
    expect(await documents.picture(document.id)).toEqual(new Uint8Array([8]))
    expect((await documents.keep({ ...document, picture: new Uint8Array() })).hasThumb).toBe(false)
    expect(await documents.picture(document.id)).toBeNull()
  })

  test('are noted from a listing, which never replaces what is known', async () => {
    const known = toKeep()
    await documents.keep(known)
    const listed = { id: `listed-${++count}`, name: 'Listed', updatedAt: '2026-01-01' }
    await documents.note(providerId, [{ ...listed, id: known.id }, listed])

    expect((await documents.find(known.id))?.name).toBe('Home')
    expect(await documents.find(listed.id)).toMatchObject({
      ...listed,
      syncStatus: 'synced',
      lastSyncedAt: '2026-01-01',
      hasFig: false
    })
    expect(await documents.file(listed.id)).toBeNull()
  })

  test('change only as their row allows', async () => {
    const document = toKeep()
    await documents.keep(document)
    expect(await documents.revise(document.id, () => null)).toBe(false)
    expect(await documents.revise('nobody', () => ({ name: 'X' }))).toBe(false)
    expect((await documents.find(document.id))?.name).toBe('Home')
  })

  test('are removed whole', async () => {
    const document = toKeep({ picture: new Uint8Array([7]) })
    await documents.keep(document)
    await documents.remove([document.id])
    expect(await documents.find(document.id)).toBeUndefined()
    expect(await documents.file(document.id)).toBeNull()
    expect(await documents.picture(document.id)).toBeNull()
  })

  test('are listed the newest first', async () => {
    const [older, newer] = ['2020-01-01', '2020-01-02'].map((updatedAt) =>
      toKeep({ downloaded: { updatedAt } })
    )
    if (!older || !newer) throw new Error('Two documents were made')
    await documents.keep(older)
    await documents.keep(newer)
    const ids = (await documents.list()).map(({ id }) => id)
    expect(ids.slice(-2)).toEqual([newer.id, older.id])
  })
})

test('a change that fails leaves everything as it was', async () => {
  const shelf = createDatabaseShelf()
  const documents = new LocalDocuments(shelf)
  const document = toKeep()
  const row = await documents.keep(document)
  const failing = shelf.write(['fig'], async (writer) => {
    await writer.remove('fig', document.id)
    await writer.putRow({ ...row, name: 'Half done' })
    throw new Error('Interrupted')
  })
  await expect(failing).rejects.toThrow('Interrupted')
  expect(await documents.find(document.id)).toEqual(row)
  expect(await documents.file(document.id)).toEqual(document.file)
})
