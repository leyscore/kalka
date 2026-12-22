import type { S3Client } from '@aws-sdk/client-s3'

import type {
  LibraryObjectRevision,
  LibraryObjectWriteOptions,
  StorageTransferProgress
} from '../types'
import { BucketUnreachableError, gotNoReply, S3HttpError } from './failure'
import { storageDownload, storageFetch, storageUpload } from './fetch'
import type * as S3SDK from './sdk'

/** Where a bucket is, and the keys that open it. */
export interface S3Address {
  bucket: string
  endpoint: string
  /** Read from the endpoint when it is not given. */
  region?: string
  keys: Record<'accessKeyId' | 'secretAccessKey', string>
}

export interface S3Object {
  key: string
  lastModified: string | null
}

type OnProgress = (progress: StorageTransferProgress) => void

interface ReadOptions extends Pick<StorageTransferProgress, 'totalBytes'> {
  onProgress: OnProgress
  signal?: AbortSignal
}

interface GetOptions {
  range?: string
  signal?: AbortSignal
  send?: typeof storageFetch
}

interface WriteOptions {
  conditions?: LibraryObjectWriteOptions
  /** For a document, which may take longer to send than a request is given. */
  large?: boolean
}

type SDK = typeof S3SDK
type Operation<Output> = (client: S3Client, sdk: SDK) => Promise<Output>

/** Pages of 1,000 objects. */
const MOST_PAGES = 50
/** What the SDK calls an error whose reply had nothing to read. */
const UNREADABLE = 'Unknown'

function refusal(error: InstanceType<SDK['S3ServiceException']>): S3HttpError {
  const status = error.$metadata.httpStatusCode ?? 0
  return error.name === UNREADABLE || !error.message
    ? new S3HttpError(status, `S3 request failed with status ${status}`)
    : new S3HttpError(status, error.message, error.name)
}

async function orNull<Output>(request: Promise<Output>): Promise<Output | null> {
  return request.catch((error: unknown) => {
    if (error instanceof S3HttpError && error.status === 404) return null
    throw error
  })
}

/** Reads a reply piece by piece, saying how far it is; stopped, it keeps nothing. */
export async function readStream(
  stream: ReadableStream<Uint8Array<ArrayBuffer>>,
  { totalBytes, onProgress, signal }: ReadOptions
): Promise<Uint8Array> {
  signal?.throwIfAborted()
  const pieces: Uint8Array<ArrayBuffer>[] = []
  let transferredBytes = 0
  const counted = new WritableStream<Uint8Array<ArrayBuffer>>({
    write(piece) {
      signal?.throwIfAborted()
      pieces.push(piece)
      transferredBytes += piece.byteLength
      onProgress({ transferredBytes, totalBytes })
    }
  })
  await stream.pipeTo(counted, { signal })
  return new Uint8Array(await new Blob(pieces).arrayBuffer())
}

/** The objects of one bucket, by key. An object that is not there reads as null. */
export class S3Bucket {
  readonly #address: S3Address
  readonly #clients = new Map<typeof storageFetch, S3Client>()

  constructor(address: S3Address) {
    this.#address = address
  }

  async #run<Output>(operation: Operation<Output>, send = storageFetch): Promise<Output> {
    // Few people keep documents in a bucket: the SDK loads with the first request to one.
    const sdk = await import('./sdk')
    try {
      const client = this.#clients.get(send) ?? sdk.createS3Client(this.#address, send)
      this.#clients.set(send, client)
      return await operation(client, sdk)
    } catch (error) {
      if (error instanceof sdk.S3ServiceException) throw refusal(error)
      throw gotNoReply(error) ? new BucketUnreachableError(error) : error
    }
  }

  #at(Key: string) {
    return { Bucket: this.#address.bucket, Key }
  }

  #get(key: string, { range, signal, send }: GetOptions = {}) {
    const input = { ...this.#at(key), Range: range }
    return orNull(
      this.#run(
        (client, { GetObjectCommand }) =>
          client.send(new GetObjectCommand(input), { abortSignal: signal }),
        send
      )
    )
  }

  /** What is known of an object without reading it. */
  async look(key: string): Promise<{ size: number | null } | null> {
    const head = await orNull(
      this.#run((client, { HeadObjectCommand }) =>
        client.send(new HeadObjectCommand(this.#at(key)))
      )
    )
    return head && { size: head.ContentLength ?? null }
  }

  async read(key: string): Promise<Uint8Array | null> {
    return (await this.readRevision(key))?.bytes ?? null
  }

  /** Reads an object that may be large. */
  async download(
    key: string,
    onProgress?: OnProgress,
    signal?: AbortSignal
  ): Promise<Uint8Array | null> {
    const reply = await this.#get(key, { signal, send: storageDownload })
    if (!reply?.Body) return null
    return onProgress
      ? readStream(reply.Body.transformToWebStream(), {
          totalBytes: reply.ContentLength || null,
          onProgress,
          signal
        })
      : reply.Body.transformToByteArray()
  }

  async readRevision(key: string): Promise<LibraryObjectRevision | null> {
    const reply = await this.#get(key)
    if (!reply?.Body) return null
    return { bytes: await reply.Body.transformToByteArray(), etag: reply.ETag ?? null }
  }

  /** The bytes from `start` up to, not including, `end`. */
  async readRange(key: string, start: number, end: number): Promise<Uint8Array | null> {
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || end <= start) {
      throw new Error('Invalid S3 byte range')
    }
    const range = `${start}-${end - 1}`
    const reply = await this.#get(key, { range: `bytes=${range}` })
    if (!reply) return null
    // `rclone serve s3` answers a range with 200, and only the header tells it from the whole.
    const partial =
      reply.$metadata.httpStatusCode === 206 || reply.ContentRange?.startsWith(`bytes ${range}/`)
    if (!partial || !reply.Body) {
      throw new Error('Storage provider did not honor the thumbnail byte range')
    }
    return reply.Body.transformToByteArray()
  }

  async write(
    key: string,
    body: Uint8Array | string,
    contentType: string,
    { conditions, large }: WriteOptions = {}
  ): Promise<void> {
    const input = {
      ...this.#at(key),
      Body: typeof body === 'string' ? new TextEncoder().encode(body) : body,
      ContentType: contentType,
      IfMatch: conditions?.ifMatch,
      IfNoneMatch: conditions?.ifNoneMatch
    }
    await this.#run(
      (client, { PutObjectCommand }) => client.send(new PutObjectCommand(input)),
      large ? storageUpload : storageFetch
    )
  }

  async delete(key: string): Promise<void> {
    await orNull(
      this.#run((client, { DeleteObjectCommand }) =>
        client.send(new DeleteObjectCommand(this.#at(key)))
      )
    )
  }

  list(prefix: string): Promise<S3Object[]> {
    const input = { Bucket: this.#address.bucket, Prefix: prefix }
    return this.#run(async (client, { paginateListObjectsV2 }) => {
      const objects: S3Object[] = []
      let pages = 0
      for await (const { Contents = [], IsTruncated } of paginateListObjectsV2({ client }, input)) {
        for (const { Key: key, LastModified } of Contents) {
          if (key) objects.push({ key, lastModified: LastModified?.toISOString() ?? null })
        }
        if (++pages === MOST_PAGES && IsTruncated) {
          throw new Error('S3 listing exceeded the 50,000-object safety limit')
        }
      }
      return objects
    })
  }
}
