import { afterAll, beforeEach, expect, spyOn, test } from 'bun:test'

import { LocalDocuments, trimKeptFiles } from '@/app/storage/documents'
import { createMemoryShelf } from '@/app/storage/documents/shelf'

const quiet = spyOn(console, 'warn').mockImplementation(() => undefined)
afterAll(() => quiet.mockRestore())

let documents: LocalDocuments
beforeEach(() => {
  documents = new LocalDocuments(createMemoryShelf())
})

/** Keeps a document of four bytes, last opened then. */
async function keep(id: string, lastOpenedAt: string, uploaded = true): Promise<void> {
  const downloaded = uploaded ? { updatedAt: '2026-01-01' } : undefined
  const file = new Uint8Array(4)
  await documents.keep({ id, providerId: 's3-compatible', name: id, file, downloaded })
  await documents.revise(id, () => ({ lastOpenedAt }))
}

async function kept(): Promise<string[]> {
  const rows = await documents.list()
  return rows.flatMap(({ id, hasFig }) => (hasFig ? id : [])).sort()
}

test('nothing is forgotten within the budget', async () => {
  await keep('a', '2026-01-01')
  expect(await trimKeptFiles(documents, '', 4)).toBe(0)
  expect(await kept()).toEqual(['a'])
})

test('the file opened longest ago goes first, and its document stays listed', async () => {
  await keep('new', '2026-03-01')
  await keep('old', '2026-01-01')
  await keep('mid', '2026-02-01')
  expect(await trimKeptFiles(documents, '', 8)).toBe(1)
  expect(await kept()).toEqual(['mid', 'new'])
  expect(await documents.file('old')).toBeNull()
  expect(await documents.find('old')).toMatchObject({ name: 'old', figSize: 0 })
})

test('what is not uploaded, deleted or in use never goes', async () => {
  await keep('unsaved', '2026-01-01', false)
  await keep('in-use', '2026-01-02')
  await keep('deleted', '2026-01-03')
  await documents.revise('deleted', () => ({ tombstoned: true }))
  await keep('spare', '2026-03-01')
  expect(await trimKeptFiles(documents, 'in-use', 0)).toBe(1)
  expect(await kept()).toEqual(['deleted', 'in-use', 'unsaved'])
})

test('a file kept before sizes were is measured, and its size noted', async () => {
  await keep('early', '2026-01-01')
  await documents.revise('early', () => ({ figSize: undefined }))
  expect(await trimKeptFiles(documents, '', 4)).toBe(0)
  expect((await documents.find('early'))?.figSize).toBe(4)
})
