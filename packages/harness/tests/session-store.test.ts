import { afterAll, beforeAll, expect, test } from 'bun:test'
import { mkdtemp, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { FileResumeStateStore } from '../src/session-store'
import { savedBy } from './fakes'

let folder = ''
beforeAll(async () => {
  folder = await mkdtemp(path.join(tmpdir(), 'kalka-harness-'))
})
afterAll(() => rm(folder, { recursive: true }))

/** A store in a folder of its own, not made yet. */
function storeIn(name: string) {
  const root = path.join(folder, name)
  return { root, store: new FileResumeStateStore(root) }
}

test('saves, loads and removes the state of a session', async () => {
  const { store } = storeIn('round-trip')
  expect(await store.load('one')).toBeUndefined()
  await store.save('one', savedBy('pi', { opaque: 'state' }))
  expect(await store.load('one')).toEqual(savedBy('pi', { opaque: 'state' }))
  await store.remove('one')
  await store.remove('one')
  expect(await store.load('one')).toBeUndefined()
})

test('keeps the state to this user, and leaves no draft behind', async () => {
  const { root, store } = storeIn('private')
  await Promise.all(['a', 'b', 'c'].map((data) => store.save('one', savedBy('pi', { data }))))
  expect(await readdir(root)).toEqual(['one.json'])
  expect((await store.load('one'))?.harnessId).toBe('pi')
  if (process.platform === 'win32') return
  expect((await stat(root)).mode & 0o777).toBe(0o700)
  expect((await stat(path.join(root, 'one.json'))).mode & 0o777).toBe(0o600)
})

test.each(['../escape', '.hidden', '', 'a/b', 'x'.repeat(129)])(
  'refuses the session id "%s"',
  async (sessionId) => {
    const { store } = storeIn('ids')
    expect(store.load(sessionId)).rejects.toThrow('Invalid harness session ID')
    expect(store.save(sessionId, savedBy('pi'))).rejects.toThrow('Invalid harness session ID')
    expect(store.remove(sessionId)).rejects.toThrow('Invalid harness session ID')
  }
)

test('refuses state that is too large, and files that hold none', async () => {
  const { root, store } = storeIn('refused')
  const large = 'x'.repeat(2 ** 20)
  await store.save('one', savedBy('pi'))
  expect(store.save('one', savedBy('pi', { large }))).rejects.toThrow('persistence size limit')

  await writeFile(path.join(root, 'larger.json'), `${large}x`)
  expect(store.load('larger')).rejects.toThrow('Persisted harness state exceeds the size limit')
  await writeFile(path.join(root, 'other.json'), JSON.stringify({ ...savedBy('pi'), type: 'x' }))
  expect(store.load('other')).rejects.toThrow('Persisted harness state is invalid')
})
