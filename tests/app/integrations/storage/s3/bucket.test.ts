import { afterEach, beforeEach, describe, expect, test } from 'bun:test'

import { readStream, S3Bucket } from '@/app/integrations/storage/s3/bucket'
import { BucketUnreachableError, S3HttpError } from '@/app/integrations/storage/s3/failure'
import { storageFetch } from '@/app/integrations/storage/s3/fetch'

import { installTestBucket, s3Error, type TestBucket } from '#tests/helpers/s3-server'

const text = (value: string) => new TextEncoder().encode(value)

let server: TestBucket
let sent: Request[]
const bucket = new S3Bucket({
  endpoint: 'storage.example.com',
  bucket: 'designs',
  region: 'auto',
  keys: { accessKeyId: 'key', secretAccessKey: 'secret' }
})

/** Answers every request with this, keeping the request. */
function answerWith(answer: (request: Request) => Response): void {
  server.intercept = (request) => {
    sent.push(request.clone())
    return answer(request)
  }
}

beforeEach(() => {
  server = installTestBucket()
  sent = []
})
afterEach(() => server.restore())

describe('a bucket', () => {
  test('is asked by path, signed, and never through the browser cache', async () => {
    answerWith(() => new Response('fig'))

    expect(await bucket.read('kalka_storage/canvases/a b.fig')).toEqual(text('fig'))
    expect(sent[0]?.url).toStartWith(
      'https://storage.example.com/designs/kalka_storage/canvases/a%20b.fig'
    )
    expect(sent[0]?.headers.get('authorization')).toStartWith('AWS4-HMAC-SHA256 ')
    expect(sent[0]?.cache).toBe('no-store')
  })

  test('is written as is, only when the condition holds, without checksums', async () => {
    answerWith(() => new Response(null))

    await bucket.write('library.json', '{}', 'application/json', {
      conditions: { ifNoneMatch: '*' }
    })

    const [request] = sent
    const headers = Object.fromEntries(request?.headers ?? [])
    expect(request?.method).toBe('PUT')
    expect(headers).toMatchObject({
      'if-none-match': '*',
      'content-type': 'application/json',
      'content-length': '2'
    })
    expect(Object.keys(headers).filter((name) => name.startsWith('x-amz-checksum'))).toEqual([])
    expect(await request?.text()).toBe('{}')
  })

  test('is listed to the last page', async () => {
    const page = (key: string, rest: string) =>
      new Response(
        `<ListBucketResult><Contents><Key>${key}</Key></Contents>${rest}</ListBucketResult>`
      )
    answerWith((request) =>
      new URL(request.url).searchParams.get('continuation-token') === 'a&b'
        ? page('second.fig', '<IsTruncated>false</IsTruncated>')
        : page(
            'first.fig',
            '<IsTruncated>true</IsTruncated><NextContinuationToken>a&amp;b</NextContinuationToken>'
          )
    )

    expect(await bucket.list('kalka_storage/')).toEqual([
      { key: 'first.fig', lastModified: null },
      { key: 'second.fig', lastModified: null }
    ])
    expect(new URL(sent[0]?.url ?? '').searchParams.get('prefix')).toBe('kalka_storage/')
  })

  test('has nothing where there is no object, and deletes it all the same', async () => {
    expect(await bucket.look('missing.fig')).toBeNull()
    expect(await bucket.read('missing.fig')).toBeNull()
    expect(await bucket.readRevision('missing.fig')).toBeNull()
    expect(await bucket.readRange('missing.fig', 0, 2)).toBeNull()
    server.intercept = () => s3Error(404, 'NoSuchKey', 'Missing')
    await bucket.delete('missing.fig')
  })

  test('says what the service said when it refuses', async () => {
    server.intercept = () => s3Error(403, 'AccessDenied', 'Key contains &lt;Code&gt;')
    const refusal: unknown = await bucket.read('private.fig').catch((error: unknown) => error)
    expect(refusal).toBeInstanceOf(S3HttpError)
    expect(refusal).toMatchObject({
      status: 403,
      code: 'AccessDenied',
      message: 'Key contains <Code>'
    })
  })

  test('gives the status of a refusal that says nothing', async () => {
    server.intercept = () => new Response(null, { status: 403 })
    await expect(bucket.look('private.fig')).rejects.toMatchObject({
      status: 403,
      code: null,
      message: 'S3 request failed with status 403'
    })
  })

  test('explains a request that got no reply', async () => {
    server.intercept = () => {
      throw new TypeError('Failed to fetch')
    }
    const failure: unknown = await bucket.read('a.fig').catch((error: unknown) => error)
    expect(failure).toBeInstanceOf(BucketUnreachableError)
    expect(failure).toHaveProperty('message', expect.stringContaining('allowed CORS origins'))
  })
})

describe('a part of an object', () => {
  test('is asked for by its first and last bytes', async () => {
    server.objects.set('document.fig', text('whole'))
    expect(await bucket.readRange('document.fig', 1, 3)).toEqual(text('ho'))
  })

  test('is recognized by its range when the status says it is the whole', async () => {
    server.intercept = () => new Response('ab', { headers: { 'content-range': 'bytes 0-1/5' } })
    expect(await bucket.readRange('document.fig', 0, 2)).toEqual(text('ab'))
  })

  test('is refused when the service sends the whole', async () => {
    server.intercept = () => new Response('whole')
    await expect(bucket.readRange('document.fig', 0, 2)).rejects.toThrow(
      'did not honor the thumbnail byte range'
    )
  })

  test('cannot be empty', async () => {
    await expect(bucket.readRange('document.fig', 2, 2)).rejects.toThrow('Invalid S3 byte range')
  })
})

describe('stopping a download', () => {
  test('keeps nothing of what had arrived, and stops the transfer', async () => {
    const stop = new AbortController()
    const progress: number[] = []
    let cancelled = false
    const stream = new ReadableStream<Uint8Array<ArrayBuffer>>({
      start(controller) {
        controller.enqueue(new Uint8Array([1, 2]))
        queueMicrotask(() => controller.enqueue(new Uint8Array([3, 4])))
      },
      cancel() {
        cancelled = true
      }
    })
    const reading = readStream(stream, {
      totalBytes: 4,
      onProgress: ({ transferredBytes }) => {
        progress.push(transferredBytes)
        stop.abort()
      },
      signal: stop.signal
    })

    await expect(reading).rejects.toHaveProperty('name', 'AbortError')
    expect(progress).toEqual([2])
    expect(cancelled).toBe(true)
  })

  test('is not taken for a timeout', async () => {
    server.intercept = (request) =>
      new Promise((_resolve, reject) => {
        request.signal.addEventListener('abort', () =>
          reject(new DOMException('Aborted', 'AbortError'))
        )
      })
    const stop = new AbortController()
    const pending = storageFetch('https://storage.example.com/a.fig', { signal: stop.signal })
    stop.abort()
    await expect(pending).rejects.toHaveProperty('name', 'AbortError')
  })
})
