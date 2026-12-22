import 'fake-indexeddb/auto'
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  setSystemTime,
  spyOn,
  test
} from 'bun:test'

import { IDBFactory } from 'fake-indexeddb'
import { openDB } from 'idb'

import { createDatabaseShelf } from '@/app/document/recovery/shelves/database'
import { createMemoryShelf } from '@/app/document/recovery/shelves/memory'
import { createRecoveryStore } from '@/app/document/recovery/store'
import type { SnapshotShelf } from '@/app/document/recovery/types'
import { APP_DATABASE_NAMES } from '@/app/storage/idb'

// Another file of the same run may hold the app's own database open: each test gets a new one.
const shared = globalThis.indexedDB
beforeEach(() => {
  globalThis.indexedDB = new IDBFactory()
})
afterEach(() => {
  setSystemTime()
})
afterAll(() => {
  globalThis.indexedDB = shared
})

const draft = (id: string, ...bytes: number[]) => ({
  id,
  documentName: `Draft ${id}`,
  figBytes: new Uint8Array(bytes)
})

describe.each([
  ['the database', createDatabaseShelf],
  ['memory', createMemoryShelf]
])('recovery in %s', (_, createShelf) => {
  test('gives back what it kept, and lists it without its bytes, the last changed first', async () => {
    const store = createRecoveryStore(createShelf())
    setSystemTime(new Date('2026-12-22T10:00:00Z'))
    const first = await store.write(draft('a', 1, 2, 3))
    setSystemTime(new Date('2026-12-22T11:00:00Z'))
    const second = await store.write({ ...draft('b', 4), sourcePath: '/work/b.fig' })

    expect(first).toEqual({
      id: 'a',
      documentName: 'Draft a',
      updatedAt: '2026-12-22T10:00:00.000Z',
      byteLength: 3,
      formatVersion: 1
    })
    expect(second.sourcePath).toBe('/work/b.fig')
    expect(await store.list()).toEqual([second, first])
    expect(await store.read('a')).toEqual({ ...first, figBytes: new Uint8Array([1, 2, 3]) })
    expect(await store.read('missing')).toBeNull()
  })

  test('replaces a snapshot, removes one, and clears them all', async () => {
    const store = createRecoveryStore(createShelf())
    for (const id of ['a', 'b', 'c']) await store.write(draft(id, 1))
    await store.write(draft('a', 9))
    expect([...((await store.read('a'))?.figBytes ?? [])]).toEqual([9])
    await store.remove('b')
    expect((await store.list()).map(({ id }) => id).toSorted()).toEqual(['a', 'c'])
    await store.clear()
    expect(await store.list()).toEqual([])
    expect(await store.read('a')).toBeNull()
  })

  test('shares no memory with who writes or reads', async () => {
    const store = createRecoveryStore(createShelf())
    const page = new Uint8Array([0, 0, 1, 2, 0])
    await store.write({ ...draft('a'), figBytes: page.subarray(2, 4) })
    page.fill(7)
    const read = await store.read('a')
    expect([...(read?.figBytes ?? [])]).toEqual([1, 2])
    expect(read?.figBytes.buffer.byteLength).toBe(2)
    read?.figBytes.fill(8)
    expect([...((await store.read('a'))?.figBytes ?? [])]).toEqual([1, 2])
  })

  test('names a document that has no name, and keeps no path a snapshot cannot be saved to', async () => {
    const store = createRecoveryStore(createShelf())
    const row = await store.write({ ...draft('a'), documentName: '', sourcePath: '/work/folder' })
    expect(row.documentName).toBe('Untitled')
    expect(row).not.toHaveProperty('sourcePath')
  })
})

test('reads the rows earlier versions wrote, whatever form their bytes have', async () => {
  const database = await openDB(APP_DATABASE_NAMES.recovery, 1, {
    upgrade(made) {
      made.createObjectStore('meta', { keyPath: 'id' })
      made.createObjectStore('fig')
    }
  })
  const row = {
    id: 'old',
    documentName: 'From last year',
    updatedAt: '2025-11-02T08:00:00.000Z',
    byteLength: 2,
    formatVersion: 1
  }
  const bytes = new Uint8Array([5, 6])
  for (const [id, stored] of Object.entries({ array: bytes, buffer: bytes.buffer })) {
    await database.put('meta', { ...row, id })
    await database.put('fig', stored, id)
  }
  database.close()

  const store = createRecoveryStore(createDatabaseShelf())
  expect(await store.list()).toHaveLength(2)
  for (const id of ['array', 'buffer'])
    expect(await store.read(id)).toEqual({ ...row, id, formatVersion: 1, figBytes: bytes })
})

describe('a database that stops working', () => {
  function failing() {
    const shelf = createMemoryShelf()
    const state = { full: false, readable: true }
    const failingShelf: SnapshotShelf = {
      ...shelf,
      rows: () => (state.readable ? shelf.rows() : Promise.reject(new Error('Cannot be read'))),
      put: (snapshot) =>
        state.full ? Promise.reject(new Error('The quota is spent')) : shelf.put(snapshot)
    }
    const causes: unknown[] = []
    const spare = createMemoryShelf()
    const store = createRecoveryStore(failingShelf, (cause) => {
      causes.push(cause)
      return spare
    })
    return { shelf, state, causes, spare, store }
  }

  test('hands its snapshots to memory, which keeps the one it refused', async () => {
    const { state, causes, store } = failing()
    await store.write(draft('a', 1))
    state.full = true
    await store.write(draft('b', 2))
    await store.write(draft('c', 3))
    expect(causes).toHaveLength(1)
    expect((await store.list()).map(({ id }) => id).toSorted()).toEqual(['a', 'b', 'c'])
    expect((await store.read('a'))?.updatedAt).toBeDefined()
  })

  test('still loses what is removed after, so it does not come back at the next start', async () => {
    const { shelf, state, store } = failing()
    await store.write(draft('a', 1))
    state.full = true
    await store.write(draft('b', 2))
    await store.remove('a')
    expect(await shelf.rows()).toEqual([])
    expect((await store.list()).map(({ id }) => id)).toEqual(['b'])
  })

  test('that gives nothing up still leaves room for new snapshots', async () => {
    const warned = spyOn(console, 'warn').mockImplementation(() => undefined)
    const { state, store } = failing()
    await store.write(draft('a', 1))
    Object.assign(state, { full: true, readable: false })
    await store.write(draft('b', 2))
    warned.mockRestore()
    expect((await store.list()).map(({ id }) => id)).toEqual(['b'])
  })
})
