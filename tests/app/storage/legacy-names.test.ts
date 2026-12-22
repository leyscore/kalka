import 'fake-indexeddb/auto'
import { expect, test } from 'bun:test'

import { migrateLegacyNames, migrateLocalStorage } from '@/app/storage/legacy-names'

import { entriesOf, textStorage } from '#tests/helpers/storage'

test('settings saved under the previous names move to kalka keys, newer values winning', () => {
  const storage = textStorage({
    'open-pencil:theme': 'light',
    'open-pencil:preferences:v1': '{"old":true}',
    'kalka:preferences:v1': '{"new":true}',
    unrelated: 'kept'
  })
  migrateLocalStorage(storage)
  expect(entriesOf(storage)).toMatchObject({
    'kalka:theme': 'light',
    'kalka:preferences:v1': '{"new":true}',
    unrelated: 'kept'
  })
  expect(storage.getItem('open-pencil:theme')).toBeNull()
})

test('a database saved under the previous name moves with its records', async () => {
  const legacy = indexedDB.open('open-pencil-recovery', 3)
  legacy.onupgradeneeded = () => {
    const store = legacy.result.createObjectStore('snapshots', { keyPath: 'id' })
    store.createIndex('byTime', 'savedAt')
    legacy.result.createObjectStore('loose')
  }
  const db = await new Promise<IDBDatabase>((resolve) => {
    legacy.onsuccess = () => resolve(legacy.result)
  })
  const write = db.transaction(['snapshots', 'loose'], 'readwrite')
  write.objectStore('snapshots').put({ id: 'a', savedAt: 1 })
  write.objectStore('loose').put('value', 'key')
  await new Promise((resolve) => {
    write.oncomplete = resolve
  })
  db.close()

  await migrateLegacyNames()

  const names = (await indexedDB.databases()).map((database) => database.name)
  expect(names).toContain('kalka-recovery')
  expect(names).not.toContain('open-pencil-recovery')
  const moved = indexedDB.open('kalka-recovery')
  const target = await new Promise<IDBDatabase>((resolve) => {
    moved.onsuccess = () => resolve(moved.result)
  })
  expect(target.version).toBe(3)
  const read = target.transaction(['snapshots', 'loose'])
  const snapshot = read.objectStore('snapshots').index('byTime').get(1)
  const loose = read.objectStore('loose').get('key')
  await new Promise((resolve) => {
    read.oncomplete = resolve
  })
  expect(snapshot.result).toEqual({ id: 'a', savedAt: 1 })
  expect(loose.result).toBe('value')
  target.close()
})
