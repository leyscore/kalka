import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test'

import { openDB } from 'idb'

import { BrowserCredentialStore } from '@/app/settings/credentials/browser'
import { MemoryCredentialStore } from '@/app/settings/credentials/memory'
import { credentialKey, credentialRef } from '@/app/settings/credentials/reference'
import { createCredentialServices } from '@/app/settings/credentials/services'
import { SwitchableCredentialStore } from '@/app/settings/credentials/switchable'
import type { CredentialRef, CredentialStore } from '@/app/settings/credentials/types'

const MODELS = credentialRef('openai-compatible', 'api-key')
const PHOTOS = credentialRef('pexels', 'api-key')
const BOTH = [MODELS, PHOTOS]

const secretsIn = (store: Pick<CredentialStore, 'read'>) =>
  Promise.all(BOTH.map((reference) => store.read(reference)))

describe('the name of a secret', () => {
  test('is the one secrets are already saved under', () => {
    expect(credentialKey(MODELS)).toBe('v1:openai-compatible:default:api-key')
    expect(credentialKey(credentialRef('s3', 'secret', 'work'))).toBe('v1:s3:work:secret')
  })

  test.each(['../../other-app', 'a:b', '', 'Upper', 'x'.repeat(65)])(
    'cannot be %p, which could reach the secret of another app',
    (name) => {
      expect(() => credentialRef(name, 'api-key')).toThrow('Credential reference is invalid')
      expect(() => credentialRef('pexels', name)).toThrow('Credential reference is invalid')
      expect(() => credentialRef('pexels', 'api-key', name)).toThrow()
    }
  )
})

test('settings change secrets and see that there is one, never what it is', async () => {
  const { manager, resolver } = createCredentialServices(new MemoryCredentialStore())
  expect(Object.keys(manager).sort()).toEqual(['availability', 'backend', 'clear', 'set', 'status'])
  expect(await manager.status(MODELS)).toBe('missing')

  await manager.set(MODELS, 'sk-models')
  expect(await manager.status(MODELS)).toBe('configured')
  expect(await secretsIn({ read: resolver.resolve })).toEqual(['sk-models', null])

  await manager.clear(MODELS)
  expect(await manager.status(MODELS)).toBe('missing')
  for (const secret of ['', 'x'.repeat(16 * 1024 + 1)])
    await expect(manager.set(MODELS, secret)).rejects.toThrow('Credential value is invalid')
})

describe('moving secrets to another store', () => {
  /** A store of one kind or another, which cannot do one thing to the photos' key. */
  function storeOf(backend: CredentialStore['backend'], broken?: 'write' | 'remove') {
    const memory = new MemoryCredentialStore()
    const attempt = async (done: 'write' | 'remove', { integrationId }: CredentialRef) => {
      if (done === broken && integrationId === PHOTOS.integrationId)
        throw new Error(`Cannot ${done}`)
    }
    const store: CredentialStore = {
      backend,
      availability: () => memory.availability(),
      status: (reference) => memory.status(reference),
      read: (reference) => memory.read(reference),
      write: (reference, secret) =>
        attempt('write', reference).then(() => memory.write(reference, secret)),
      remove: (reference) => attempt('remove', reference).then(() => memory.remove(reference))
    }
    return { store, memory }
  }

  async function fromAStoreWithBoth(broken?: 'remove') {
    const { store, memory } = storeOf('memory', broken)
    await memory.write(MODELS, 'sk-models')
    await memory.write(PHOTOS, 'sk-photos')
    return { memory, store: new SwitchableCredentialStore(store) }
  }

  test.each([
    [false, ['sk-models', 'sk-photos']],
    [true, [null, null]]
  ])(
    'takes all of them, and clears the old store when told to: %p',
    async (clearPrevious, left) => {
      const { memory, store } = await fromAStoreWithBoth()
      // Whoever holds the store finds the secrets where they are now.
      const { manager, resolver } = createCredentialServices(store)
      await store.switchTo(storeOf('browser').store, BOTH, { clearPrevious })
      expect(manager.backend).toBe('browser')
      expect(await secretsIn({ read: resolver.resolve })).toEqual(['sk-models', 'sk-photos'])
      expect(await secretsIn(memory)).toEqual(left)
    }
  )

  test.each([
    ['one cannot be copied', undefined, 'write'],
    ['one cannot be removed from the old store', 'remove', undefined]
  ] as const)('stays where it was when %s, and leaves no copy', async (_, removing, writing) => {
    const { store } = await fromAStoreWithBoth(removing)
    const next = storeOf('browser', writing)
    const move = store.switchTo(next.store, BOTH, { clearPrevious: true })
    await expect(move).rejects.toThrow(`Cannot ${removing ?? writing}`)
    expect(store.backend).toBe('memory')
    expect(await secretsIn(store)).toEqual(['sk-models', 'sk-photos'])
    expect(await secretsIn(next.memory)).toEqual([null, null])
  })
})

describe('secrets kept in the browser', () => {
  /** Opens the database behind the store's back. */
  async function inDatabase<T>(use: (database: Awaited<ReturnType<typeof openDB>>) => Promise<T>) {
    const database = await openDB('kalka-credentials', 1)
    try {
      return await use(database)
    } finally {
      database.close()
    }
  }
  async function forgetAll() {
    await new BrowserCredentialStore().availability()
    await inDatabase((database) =>
      Promise.all([database.clear('credentials'), database.clear('metadata')])
    )
  }
  beforeEach(forgetAll)
  afterEach(forgetAll)

  test('are there on the next visit, and unreadable in the database', async () => {
    const store = new BrowserCredentialStore()
    expect(await store.availability()).toBe('available')
    await store.write(MODELS, 'sk-models')
    expect(await secretsIn(new BrowserCredentialStore())).toEqual(['sk-models', null])

    const sealed = await inDatabase((database) =>
      database.get('credentials', credentialKey(MODELS))
    )
    const bytes = Object.values(sealed).map((part) => Buffer.from(part as Uint8Array).toString())
    expect(bytes.join('').length).toBeGreaterThan(1)
    expect(bytes.join('')).not.toContain('sk-models')

    await store.remove(MODELS)
    expect(await store.status(MODELS)).toBe('missing')
  })

  test('are sealed with one key, though two tabs each made one at once', async () => {
    const [one, other] = [new BrowserCredentialStore(), new BrowserCredentialStore()]
    await Promise.all([one.write(MODELS, 'sk-models'), other.write(PHOTOS, 'sk-photos')])
    expect(await secretsIn(new BrowserCredentialStore())).toEqual(['sk-models', 'sk-photos'])
  })

  test('can be saved again once the key can be made', async () => {
    const failing = spyOn(crypto.subtle, 'generateKey').mockRejectedValueOnce(new Error('Busy'))
    const store = new BrowserCredentialStore()
    const saving = store.write(MODELS, 'sk-models')
    await expect(saving).rejects.toThrow('Browser credential operation failed')
    await store.write(MODELS, 'sk-models')
    expect(await store.read(MODELS)).toBe('sk-models')
    failing.mockRestore()
  })
})
