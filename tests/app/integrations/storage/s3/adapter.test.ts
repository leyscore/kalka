import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import { readFileSync } from 'node:fs'

import { createS3StorageAdapter } from '@/app/integrations/storage/s3/adapter'

import { installTestBucket, s3Error, type TestBucket } from '#tests/helpers/s3-server'

const FOLDER = 'kalka_storage/canvases'
const text = (value: string) => new TextEncoder().encode(value)

let server: TestBucket
let secretsRead: string[]

const storage = createS3StorageAdapter({
  preferences: { endpoint: 'https://storage.example.com', bucket: 'designs', region: 'auto' },
  async resolveCredential(field) {
    secretsRead.push(field)
    return 'secret'
  }
})

beforeEach(() => {
  server = installTestBucket()
  secretsRead = []
})
afterEach(() => server.restore())

describe('documents in a bucket', () => {
  // Buckets in use are full of these: they are read for as long as Kalka is.
  test('are kept under names that do not change', async () => {
    await storage.putDocument('a-1', text('fig'), { name: 'Home', updatedAt: '2026-05-01' })
    await storage.putThumbnail?.('a-1', text('jpg'))
    await storage.testConnection()

    const kept = [...server.objects].map(([key, bytes]) => [key, new TextDecoder().decode(bytes)])
    expect(Object.fromEntries(kept)).toEqual({
      [`${FOLDER}/a-1.fig`]: 'fig',
      [`${FOLDER}/a-1.meta.json`]: '{"name":"Home","updatedAt":"2026-05-01"}',
      [`${FOLDER}/a-1.thumb.jpg`]: 'jpg',
      'kalka_storage/.kalka-namespace': '{"app":"kalka","version":1}'
    })
  })

  test('are listed the newest first, under a name even when theirs is unreadable', async () => {
    const quiet = spyOn(console, 'warn').mockImplementation(() => undefined)
    for (const id of ['named', 'nameless', 'broken', 'blank', 'refused', 'folder/inside']) {
      server.objects.set(`${FOLDER}/${id}.fig`, text('fig'))
    }
    server.objects.set(
      `${FOLDER}/named.meta.json`,
      text('{"name":"Home","updatedAt":"2026-05-01"}')
    )
    server.objects.set(`${FOLDER}/broken.meta.json`, text('not json'))
    server.objects.set(`${FOLDER}/blank.meta.json`, text('{"name":" ","updatedAt":"2025-01-01"}'))
    server.intercept = (_request, key) =>
      key.endsWith('refused.meta.json') ? s3Error(403, 'AccessDenied', 'No') : undefined

    const listed = '2026-01-02T03:04:05.000Z'
    const guessed = (id: string) => ({
      id,
      name: id,
      updatedAt: listed,
      metadataAuthoritative: false
    })
    expect(await storage.listDocuments()).toEqual([
      { id: 'named', name: 'Home', updatedAt: '2026-05-01', metadataAuthoritative: true },
      guessed('nameless'),
      guessed('broken'),
      guessed('refused'),
      { id: 'blank', name: 'blank', updatedAt: '2025-01-01', metadataAuthoritative: false }
    ])
    expect(quiet).toHaveBeenCalledTimes(1)
    quiet.mockRestore()
  })

  test('are downloaded with their progress, and say when they are gone', async () => {
    server.objects.set(`${FOLDER}/a.fig`, text('whole'))
    const progress: unknown[] = []
    const bytes = await storage.getDocument('a', (step) => progress.push(step))
    expect(bytes).toEqual(text('whole'))
    expect(progress).toEqual([{ transferredBytes: 5, totalBytes: 5 }])
    await expect(storage.getDocument('b')).rejects.toThrow('Document not found: b')
  })

  test('are deleted with all that goes with them', async () => {
    await storage.putDocument('a', text('fig'), { name: 'A', updatedAt: '2026-05-01' })
    await storage.putThumbnail?.('a', text('jpg'))
    await storage.deleteDocument('a')
    await storage.deleteDocument('a')
    expect([...server.objects]).toEqual([])
  })

  test('have the picture that is inside their file, read without the rest of it', async () => {
    const file = new Uint8Array(readFileSync('tests/fixtures/gold-preview.fig'))
    server.objects.set(`${FOLDER}/a.fig`, file)
    const picture = await storage.getThumbnail?.('a')
    expect([...(picture?.subarray(1, 4) ?? [])]).toEqual([...text('PNG')])
    expect(server.requests.filter((request) => request.startsWith('GET')).length).toBeGreaterThan(0)
    expect(await storage.getThumbnail?.('missing')).toBeNull()
  })

  test('are not asked for once the request is given up', async () => {
    const stopped = AbortSignal.abort()
    await expect(storage.getDocument('a', undefined, stopped)).rejects.toHaveProperty(
      'name',
      'AbortError'
    )
    expect(secretsRead).toEqual([])
    expect(server.requests).toEqual([])
  })
})

describe('testing the connection', () => {
  test('claims the folder once', async () => {
    const connected = { ok: true, message: 'Connected. Storage namespace is ready.' }
    expect(await storage.testConnection()).toEqual(connected)
    expect(await storage.testConnection()).toEqual(connected)
    expect(server.requests.filter((request) => request.startsWith('PUT'))).toHaveLength(1)
  })

  test('tells apart keys that may not write and a bucket out of reach', async () => {
    server.intercept = (request) =>
      request.method === 'PUT' ? s3Error(403, 'AccessDenied', 'No') : undefined
    expect(await storage.testConnection()).toEqual({
      ok: false,
      message: 'Cannot write to this bucket. Check access permissions and bucket name.'
    })
    server.intercept = () => {
      throw new TypeError('Failed to fetch')
    }
    const unreachable = await storage.testConnection()
    expect(unreachable.ok).toBe(false)
    expect(unreachable.message).toStartWith('The browser could not reach this bucket from ')
  })

  test('needs an address and keys', async () => {
    const without = (preferences: Record<string, string>, secret: string | null) =>
      createS3StorageAdapter({ preferences, resolveCredential: async () => secret })
    await expect(without({}, null).testConnection()).rejects.toThrow('S3 credentials are required')
    await expect(without({}, 'x').testConnection()).rejects.toThrow('S3 endpoint is required')
    await expect(without({ endpoint: 'a.com' }, 'x').testConnection()).rejects.toThrow(
      'S3 bucket is required'
    )
  })
})

test('a library published by someone else in the meantime is not written over', async () => {
  const { libraryObjects } = storage
  if (!libraryObjects) throw new Error('S3 storage keeps libraries')
  await libraryObjects.putObject('libraries/a', {
    bytes: text('1'),
    contentType: 'text/plain'
  })
  expect(await libraryObjects.getRevision?.('libraries/a')).toEqual({
    bytes: text('1'),
    etag: '"1"'
  })
  server.intercept = () => s3Error(412, 'PreconditionFailed', 'Changed')
  await expect(
    libraryObjects.putObject(
      'libraries/a',
      { bytes: text('2'), contentType: 'text/plain' },
      { ifMatch: '"0"' }
    )
  ).rejects.toThrow('Library revision conflict: latest revision has changed')
})
