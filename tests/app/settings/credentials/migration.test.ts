import { describe, expect, test } from 'bun:test'

import { MemoryCredentialStore } from '@/app/settings/credentials/memory'
import {
  hasLegacyCredential,
  initializeCredentialMigration,
  migrateLegacyCredentials,
  PEXELS_CREDENTIAL,
  providerCredentialRef
} from '@/app/settings/credentials/migration'

import { entriesOf, textStorage } from '#tests/helpers/storage'

const OPENROUTER = providerCredentialRef('openrouter')
const ANTHROPIC = providerCredentialRef('anthropic')
const DONE = { 'kalka:credential-migration': '1' }

describe('a key saved as plain text', () => {
  test('is known to wait until it is moved, and only for its own profile', () => {
    const storage = textStorage({ 'kalka:ai-key:openrouter': 'sk-router' })
    const other = providerCredentialRef('openrouter', 'work')
    const waiting = [OPENROUTER, ANTHROPIC, other].map((key) => hasLegacyCredential(key, storage))
    expect(waiting).toEqual([true, false, false])
    storage.setItem('kalka:credential-migration', '1')
    expect(hasLegacyCredential(OPENROUTER, storage)).toBe(false)
    expect(storage.getItem('kalka:ai-key:openrouter')).toBe('sk-router')
  })

  test('moves into the store, whichever of its old names it has', async () => {
    const store = new MemoryCredentialStore()
    const storage = textStorage({
      'kalka:openrouter-api-key': 'sk-router',
      'kalka:ai-key:anthropic': ' sk-ant ',
      'kalka:pexels-api-key': 'sk-photos',
      'kalka:theme': 'dark'
    })
    expect(await migrateLegacyCredentials(storage, store)).toBe(true)
    const keys = [OPENROUTER, ANTHROPIC, PEXELS_CREDENTIAL]
    const moved = await Promise.all(keys.map((key) => store.read(key)))
    expect(moved).toEqual(['sk-router', 'sk-ant', 'sk-photos'])
    expect(entriesOf(storage)).toEqual({ ...DONE, 'kalka:theme': 'dark' })
  })

  test('gives way to one saved since', async () => {
    const store = new MemoryCredentialStore()
    await store.write(ANTHROPIC, 'sk-new')
    const storage = textStorage({ 'kalka:ai-key:anthropic': 'sk-old' })
    expect(await migrateLegacyCredentials(storage, store)).toBe(true)
    expect(await store.read(ANTHROPIC)).toBe('sk-new')
    expect(entriesOf(storage)).toEqual(DONE)
  })

  test('does not come back once it was moved and then removed', async () => {
    const store = new MemoryCredentialStore()
    const storage = textStorage({ 'kalka:pexels-api-key': 'sk-photos' })
    await migrateLegacyCredentials(storage, store)
    await store.remove(PEXELS_CREDENTIAL)
    await migrateLegacyCredentials(storage, store)
    expect(hasLegacyCredential(PEXELS_CREDENTIAL, storage)).toBe(false)
    expect(await store.read(PEXELS_CREDENTIAL)).toBeNull()
  })

  test.each([
    ['is not there', { availability: async () => 'unavailable' as const }],
    ['does not keep it', { write: async () => undefined }]
  ])('stays as it is when the store %s', async (_, broken) => {
    const storage = textStorage({ 'kalka:ai-key:openrouter': 'sk-router' })
    const store = Object.assign(new MemoryCredentialStore(), broken)
    expect(await migrateLegacyCredentials(storage, store)).toBe(false)
    expect(entriesOf(storage)).toEqual({ 'kalka:ai-key:openrouter': 'sk-router' })
  })
})

test('callers at the same time share one move, and each place has its own', async () => {
  const photos = textStorage({ 'kalka:pexels-api-key': 'sk-photos' })
  const models = textStorage({ 'kalka:ai-key:anthropic': 'sk-ant' })
  let looks = 0
  const counted: Storage = {
    ...photos,
    length: photos.length,
    key(index) {
      looks++
      return photos.key(index)
    }
  }
  const moves = [counted, counted, models].map((storage) => initializeCredentialMigration(storage))
  expect(await Promise.all(moves)).toEqual([true, true, true])
  expect(looks).toBe(1)
  expect([photos, models].map(entriesOf)).toEqual([DONE, DONE])
})
