import 'fake-indexeddb/auto'
import { afterAll, beforeAll, beforeEach, expect, spyOn, test } from 'bun:test'
import { readFileSync } from 'node:fs'

import { storageCredentialRefs, writeStoragePreference } from '@/app/integrations/storage'
import { appCredentialServices } from '@/app/settings/credentials/app'
import { localDocuments } from '@/app/storage/documents'
import { keepDownload, resumeStorageSync, saveForUpload } from '@/app/storage/sync'
import { onWorkspaceChange } from '@/app/storage/workspace/changes'
import { createStorageWorkspaceSource } from '@/app/storage/workspace/source'

import { installTestBucket, s3Error, type TestBucket } from '#tests/helpers/s3-server'

const providerId = 's3-compatible'
const file = new Uint8Array(readFileSync('tests/fixtures/gold-preview.fig'))
const quiet = spyOn(console, 'warn').mockImplementation(() => undefined)
let server: TestBucket

beforeAll(() => {
  // Bun has a `navigator`, but no network state to tell.
  Object.defineProperty(navigator, 'onLine', { value: true, configurable: true })
  server = installTestBucket()
})
beforeEach(async () => {
  server.intercept = null
  server.objects.clear()
  writeStoragePreference(providerId, 'endpoint', 'https://storage.example.com')
  writeStoragePreference(providerId, 'bucket', 'designs')
  for (const reference of storageCredentialRefs(providerId)) {
    await appCredentialServices.manager.set(reference, 'secret')
  }
})
afterAll(() => {
  Reflect.deleteProperty(navigator, 'onLine')
  server.restore()
  quiet.mockRestore()
})

async function untilStatus(id: string, status: string, error: string | null = null) {
  const deadline = Date.now() + 4_000
  for (;;) {
    const row = await localDocuments().find(id)
    if (row?.syncStatus === status && row.lastSyncError === error) return row
    if (Date.now() > deadline) throw new Error(`Still ${row?.syncStatus}: ${row?.lastSyncError}`)
    await Bun.sleep(5)
  }
}

test('a save is kept here with its picture, then uploaded', async () => {
  const changed: string[] = []
  const stop = onWorkspaceChange((workspace) => changed.push(workspace))
  await saveForUpload({ id: 'saved', providerId, name: 'Home', file })
  expect(await localDocuments().file('saved')).toEqual(file)
  expect((await localDocuments().picture('saved'))?.byteLength).toBeGreaterThan(0)

  const row = await untilStatus('saved', 'synced')
  expect(row.lastSyncedAt).not.toBeNull()
  expect(server.objects.get('kalka_storage/canvases/saved.fig')).toEqual(file)
  // Once for the save, once for the upload, which is told just after it is noted.
  for (let tries = 0; tries < 100 && changed.length < 2; tries++) await Bun.sleep(1)
  stop()
  expect(changed).toEqual([providerId, providerId])
})

test('a save the workspace refuses waits here until the settings are repaired', async () => {
  server.intercept = () => s3Error(403, 'AccessDenied', 'Access Denied')
  await saveForUpload({ id: 'refused', providerId, name: 'Home', file })
  await untilStatus('refused', 'error', 'Access Denied')
  expect(await localDocuments().file('refused')).toEqual(file)

  server.intercept = null
  await resumeStorageSync()
  await untilStatus('refused', 'synced')
  expect(server.objects.has('kalka_storage/canvases/refused.fig')).toBe(true)
})

test('a document saved again during its upload is not taken for uploaded', async () => {
  let again: Promise<void> | undefined
  server.intercept = (request, key) => {
    if (request.method === 'PUT' && key.endsWith('twice.fig')) {
      again ??= saveForUpload({ id: 'twice', providerId, name: 'Second', file })
      return again.then(() => new Response(null))
    }
    return undefined
  }
  await saveForUpload({ id: 'twice', providerId, name: 'First', file })
  expect(await untilStatus('twice', 'synced')).toMatchObject({ revision: 2, name: 'Second' })
  expect(
    new TextDecoder().decode(server.objects.get('kalka_storage/canvases/twice.meta.json'))
  ).toContain('Second')
})

test('a download is kept without being sent back', async () => {
  server.requests.length = 0
  await keepDownload({ id: 'fetched', providerId, name: 'Theirs', file }, '2026-01-01')
  expect(await untilStatus('fetched', 'synced')).toMatchObject({ updatedAt: '2026-01-01' })
  await Bun.sleep(20)
  expect(server.requests).toEqual([])
})

test('the workspace lists its documents, and keeps the pictures it shows', async () => {
  const known = await localDocuments().list()
  await localDocuments().remove(known.map(({ id }) => id))
  server.objects.set('kalka_storage/canvases/theirs.fig', file)
  const configured: boolean[] = []
  const source = createStorageWorkspaceSource((found) => configured.push(found))

  expect((await source.refresh())?.map(({ id }) => id)).toEqual(['theirs'])
  expect(configured).toEqual([true])
  const picture = await source.loadPreview('theirs')
  expect(picture?.byteLength).toBeGreaterThan(0)
  server.requests.length = 0
  expect(await source.loadPreview('theirs')).toEqual(picture)
  expect(server.requests).toEqual([])

  // Without its settings the workspace still shows what is known of it here.
  writeStoragePreference(providerId, 'bucket', '')
  expect((await source.refresh())?.map(({ id }) => id)).toEqual(['theirs'])
  expect(configured).toEqual([true, false])
})
