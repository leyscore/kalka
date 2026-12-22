/** A bucket that lives in memory, answering the requests `fetch` is given as S3 would. */
export interface TestBucket {
  objects: Map<string, Uint8Array>
  /** What was asked, such as `PUT kalka_storage/canvases/a.fig`. */
  requests: string[]
  /** Answers in the bucket's place when it returns a response. */
  intercept: ((request: Request, key: string) => Response | Promise<Response> | undefined) | null
  restore(): void
}

const xml = (body: string, status = 200) =>
  new Response(`<?xml version="1.0"?>${body}`, {
    status,
    headers: { 'content-type': 'application/xml' }
  })

export const s3Error = (status: number, code: string, message: string) =>
  xml(`<Error><Code>${code}</Code><Message>${message}</Message></Error>`, status)

const LISTED_DATE = '2026-01-02T03:04:05.000Z'

export function installTestBucket(name = 'designs'): TestBucket {
  const originalFetch = globalThis.fetch
  const objects = new Map<string, Uint8Array>()

  function list(prefix: string): Response {
    const contents = [...objects.keys()]
      .filter((key) => key.startsWith(prefix))
      .map(
        (key) => `<Contents><Key>${key}</Key><LastModified>${LISTED_DATE}</LastModified></Contents>`
      )
    return xml(
      `<ListBucketResult>${contents.join('')}<IsTruncated>false</IsTruncated></ListBucketResult>`
    )
  }

  function read(request: Request, bytes: Uint8Array): Response {
    const range = /^bytes=(\d+)-(\d+)$/.exec(request.headers.get('range') ?? '')
    if (!range) {
      const headers = { 'content-length': String(bytes.byteLength), etag: '"1"' }
      return new Response(request.method === 'HEAD' ? null : bytes.slice(), { headers })
    }
    const [start, last] = [Number(range[1]), Number(range[2])]
    return new Response(bytes.slice(start, last + 1), {
      status: 206,
      headers: { 'content-range': `bytes ${start}-${last}/${bytes.byteLength}` }
    })
  }

  async function answer(request: Request, key: string, url: URL): Promise<Response> {
    if (!key) return list(url.searchParams.get('prefix') ?? '')
    if (request.method === 'PUT') {
      objects.set(key, new Uint8Array(await request.arrayBuffer()))
      return new Response(null, { status: 200 })
    }
    if (request.method === 'DELETE') {
      objects.delete(key)
      return new Response(null, { status: 204 })
    }
    const bytes = objects.get(key)
    if (bytes) return read(request, bytes)
    return request.method === 'HEAD'
      ? new Response(null, { status: 404 })
      : s3Error(404, 'NoSuchKey', 'Missing')
  }

  const bucket: TestBucket = {
    objects,
    requests: [],
    intercept: null,
    restore: () => {
      globalThis.fetch = originalFetch
    }
  }
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init)
    const url = new URL(request.url)
    const key = decodeURIComponent(url.pathname).replace(`/${name}`, '').replace(/^\//, '')
    bucket.requests.push(`${request.method} ${key || `?${url.searchParams.get('prefix')}`}`)
    return (await bucket.intercept?.(request, key)) ?? answer(request, key, url)
  }) as typeof fetch
  return bucket
}
