import { mapAsync } from 'es-toolkit/array'
import * as v from 'valibot'

import { extractFigThumbnailFromReader } from '@kalka/fig'

import { errorFacts } from '@/app/runtime/error'

import type {
  LibraryObjectStore,
  StorageAdapter,
  StorageDocument,
  StorageDocumentMetadata,
  StorageProviderRuntime
} from '../types'
import { S3Bucket } from './bucket'
import { BucketUnreachableError, gotNoReply, S3HttpError } from './failure'
import { documentIdOfKey, documentKeys, DOCUMENTS_FOLDER, FOLDER_MARKER } from './layout'

/** How many documents have their name read at once: a large bucket has hundreds. */
const DETAILS_AT_ONCE = 12

const Text = v.fallback(
  v.pipe(
    v.string(),
    v.check((text) => text.trim() !== '')
  ),
  ''
)
const Details = v.pipe(v.string(), v.parseJson(), v.object({ name: Text, updatedAt: Text }))

/** The name and date kept beside a document, each left out when it cannot be read. */
function readDetails(bytes: Uint8Array | null): Partial<StorageDocumentMetadata> {
  if (!bytes) return {}
  const details = v.safeParse(Details, new TextDecoder().decode(bytes))
  if (!details.success) return {}
  const { name, updatedAt } = details.output
  return { ...(name && { name }), ...(updatedAt && { updatedAt }) }
}

async function openBucket(runtime: StorageProviderRuntime): Promise<S3Bucket> {
  const [accessKeyId, secretAccessKey] = await Promise.all(
    ['access-key-id', 'secret-access-key'].map((field) => runtime.resolveCredential(field))
  )
  if (!accessKeyId || !secretAccessKey) throw new Error('S3 credentials are required')
  const preferences: Partial<Record<string, string>> = runtime.preferences
  const required = (field: string) => {
    const value = preferences[field]?.trim()
    if (!value) throw new Error(`S3 ${field} is required`)
    return value
  }
  return new S3Bucket({
    endpoint: required('endpoint'),
    bucket: required('bucket'),
    region: preferences.region,
    keys: { accessKeyId, secretAccessKey }
  })
}

/** Marks the folder as Kalka's, which also shows that the keys may write. */
async function claimFolder(bucket: S3Bucket): Promise<void> {
  const { key, body } = FOLDER_MARKER
  if (await bucket.look(key)) return
  try {
    await bucket.write(key, body, 'application/json')
  } catch (error) {
    const forbidden = error instanceof S3HttpError && [401, 403].includes(error.status)
    if (!forbidden) throw error
    throw new Error('Cannot write to this bucket. Check access permissions and bucket name.', {
      cause: error
    })
  }
}

/** The files of component libraries, in the same bucket but in a folder of their own. */
function libraryObjects(open: () => Promise<S3Bucket>): LibraryObjectStore {
  return {
    listObjects: async (prefix) => (await open()).list(prefix),
    getObject: async (key) => (await open()).read(key),
    getRevision: async (key) => (await open()).readRevision(key),
    async putObject(key, { bytes, contentType }, conditions) {
      const bucket = await open()
      try {
        await bucket.write(key, bytes, contentType, { conditions })
      } catch (error) {
        const outrun = error instanceof S3HttpError && [409, 412].includes(error.status)
        if (!outrun) throw error
        throw new Error('Library revision conflict: latest revision has changed', { cause: error })
      }
    }
  }
}

/** A bucket as a place for documents, each one a `.fig` with its name in a file beside it. */
export function createS3StorageAdapter(runtime: StorageProviderRuntime): StorageAdapter {
  const open = () => openBucket(runtime)

  return {
    async testConnection() {
      const bucket = await open()
      try {
        await claimFolder(bucket)
        await bucket.list(DOCUMENTS_FOLDER)
        return { ok: true, message: 'Connected. Storage namespace is ready.' }
      } catch (error) {
        const { message } = gotNoReply(error) ? new BucketUnreachableError() : errorFacts(error)
        return { ok: false, message }
      }
    },

    async listDocuments() {
      const bucket = await open()
      const files = (await bucket.list(DOCUMENTS_FOLDER)).flatMap(({ key, lastModified }) => {
        const id = documentIdOfKey(key)
        return id ? { id, lastModified } : []
      })
      const documents = await mapAsync(
        files,
        async ({ id, lastModified }): Promise<StorageDocument> => {
          const bytes = await bucket.read(documentKeys(id).details).catch((error: unknown) => {
            console.warn('[Storage] Document metadata fetch failed:', id, error)
            return null
          })
          const { name, updatedAt } = readDetails(bytes)
          return {
            id,
            name: name ?? id,
            updatedAt: updatedAt ?? lastModified ?? new Date(0).toISOString(),
            metadataAuthoritative: name !== undefined && updatedAt !== undefined
          }
        },
        { concurrency: DETAILS_AT_ONCE }
      )
      return documents.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    },

    async getDocument(id, onProgress, signal) {
      signal?.throwIfAborted()
      const bytes = await (await open()).download(documentKeys(id).file, onProgress, signal)
      if (!bytes) throw new Error(`Document not found: ${id}`)
      return bytes
    },

    /** The file goes first: a document is listed by it, and one without a name still opens. */
    async putDocument(id, bytes, { name, updatedAt }) {
      const bucket = await open()
      const { file, details } = documentKeys(id)
      await bucket.write(file, bytes, 'application/octet-stream', { large: true })
      await bucket.write(details, JSON.stringify({ name, updatedAt }), 'application/json')
    },

    async deleteDocument(id) {
      const bucket = await open()
      const removals = await Promise.allSettled(
        Object.values(documentKeys(id)).map((key) => bucket.delete(key))
      )
      for (const removal of removals) if (removal.status === 'rejected') throw removal.reason
    },

    async putThumbnail(id, bytes) {
      await (await open()).write(documentKeys(id).picture, bytes, 'image/jpeg')
    },

    /** Read out of the document, of which only the parts that hold the picture are fetched. */
    async getThumbnail(id) {
      const bucket = await open()
      const { file } = documentKeys(id)
      const size = (await bucket.look(file))?.size
      if (size === null || size === undefined) return null
      return extractFigThumbnailFromReader({
        size,
        read: async (start, end) => (await bucket.readRange(file, start, end)) ?? new Uint8Array()
      })
    },

    libraryObjects: libraryObjects(open)
  }
}
