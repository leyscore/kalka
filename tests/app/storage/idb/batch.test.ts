import { expect, test } from 'bun:test'

import { batchedRead, deleteFromCursor } from '@/app/storage/idb'

test('reads asked for in the same turn share one call, each answered by its key', async () => {
  const calls: string[][] = []
  const read = batchedRead<string>((keys) => {
    calls.push(keys)
    return Promise.resolve(keys.map((key) => (key === 'none' ? null : key.toUpperCase())))
  })
  expect(await Promise.all([read('a'), read('none'), read('b')])).toEqual(['A', null, 'B'])
  expect(calls).toEqual([['a', 'none', 'b']])
  // A later turn is a batch of its own.
  expect(await read('c')).toBe('C')
  expect(calls).toHaveLength(2)
})

test('a batch that fails answers null for each key', async () => {
  const read = batchedRead<string>(() => Promise.reject(new Error('closed')))
  expect(await Promise.all([read('a'), read('b')])).toEqual([null, null])
})

test('deletes only as many rows as asked, from where the cursor stands', async () => {
  const rows = ['old', 'older', 'recent']
  const deleted: string[] = []
  const cursorAt = (index: number): Parameters<typeof deleteFromCursor>[0] =>
    index < rows.length
      ? {
          delete: () => {
            deleted.push(rows[index])
            return Promise.resolve()
          },
          continue: () => Promise.resolve(cursorAt(index + 1))
        }
      : null
  await deleteFromCursor(cursorAt(0), 2)
  expect(deleted).toEqual(['old', 'older'])
  await deleteFromCursor(null, 3)
  expect(deleted).toHaveLength(2)
})
