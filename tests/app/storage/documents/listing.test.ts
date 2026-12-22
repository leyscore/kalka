import { expect, test } from 'bun:test'

import type { StorageDocument } from '@/app/integrations/storage'
import { mergeListing, type DocumentRow } from '@/app/storage/documents'
import { rowOfListed } from '@/app/storage/documents/row'

const here = (id: string, changes: Partial<DocumentRow> = {}): DocumentRow => ({
  ...rowOfListed('s3-compatible', { id, name: `${id} here`, updatedAt: '2026-01-02' }),
  ...changes
})
const there = (id: string): StorageDocument => ({
  id,
  name: `${id} there`,
  updatedAt: '2026-01-01',
  metadataAuthoritative: true
})
const names = (rows: DocumentRow[], remote: StorageDocument[]) =>
  mergeListing(rows, remote).documents.map(({ name }) => name)

test('a document saved here shows as it is here until it is uploaded', () => {
  expect(names([here('a', { syncStatus: 'pending' })], [there('a')])).toEqual(['a here'])
  expect(names([here('a', { syncStatus: 'error' })], [there('a')])).toEqual(['a here'])
  expect(names([here('a')], [there('a')])).toEqual(['a there'])
})

test('both sides are listed together, the newest first', () => {
  const { documents, unknown } = mergeListing([here('mine')], [there('theirs')])
  expect(documents.map(({ id }) => id)).toEqual(['mine', 'theirs'])
  expect(unknown.map(({ id }) => id)).toEqual(['theirs'])
})

test('a document deleted here is hidden, and forgotten once it is gone there', () => {
  const deleted = [here('a', { tombstoned: true })]
  expect(mergeListing(deleted, [there('a')])).toEqual({ documents: [], unknown: [], gone: [] })
  expect(mergeListing(deleted, [])).toEqual({ documents: [], unknown: [], gone: ['a'] })
})
