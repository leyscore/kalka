import { afterEach, describe, expect, test } from 'bun:test'

import { createDeferred } from '@/app/runtime/deferred'
import {
  createTauriFetch,
  tauriFetch,
  withAbortSignal,
  type ProxyHttpRequest,
  type ProxyHttpStreamRead,
  type ProxyHttpStreamRequest
} from '@/app/tauri/http'

import { fakeDesktop } from '#tests/helpers/tauri/desktop'
import { clearTauriMocks } from '#tests/helpers/tauri/mocks'

afterEach(clearTauriMocks)

const SITE = 'https://site.test/page'
const bytes = (text: string) => [...new TextEncoder().encode(text)]
const text = (body: number[] = []) => new TextDecoder().decode(Uint8Array.from(body))

/** The desktop app answering every request, and the requests it was given. */
async function answering(answer: object = { status: 204, headers: [], body: [], url: SITE }) {
  const requests: ProxyHttpRequest[] = []
  await fakeDesktop({
    proxy_http_request: ({ request }: { request: ProxyHttpRequest }) => {
      requests.push(request)
      return answer
    }
  })
  return requests
}

const refuse = () => Promise.reject(new Error('Sent by the page itself'))

describe('a request made by the desktop app', () => {
  test('is sent by the main process and answered as the server did', async () => {
    const requests = await answering({
      status: 201,
      headers: [{ name: 'x-made-by', value: 'site' }],
      body: bytes('Made'),
      url: `${SITE}/made`
    })
    const post = createTauriFetch({ timeoutMs: 15_000, maxResponseBytes: 99, nativeFetch: refuse })
    const response = await post(SITE, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{"a":1}'
    })

    expect(requests).toEqual([
      {
        url: SITE,
        method: 'POST',
        headers: [{ name: 'content-type', value: 'application/json' }],
        body: bytes('{"a":1}'),
        follow_redirects: true,
        timeout_ms: 15_000,
        max_response_bytes: 99
      }
    ])
    expect(response.status).toBe(201)
    expect(response.url).toBe(`${SITE}/made`)
    expect(response.headers.get('x-made-by')).toBe('site')
    expect(await response.text()).toBe('Made')
  })

  test('may be an address or a whole request', async () => {
    const requests = await answering()
    await tauriFetch(new URL(SITE))
    await tauriFetch(new Request(SITE, { method: 'PUT', body: 'words', redirect: 'manual' }))

    expect(requests.map(({ url, method }) => [url, method])).toEqual([
      [SITE, 'GET'],
      [SITE, 'PUT']
    ])
    expect(requests[0].body).toBeUndefined()
    expect(text(requests[1].body)).toBe('words')
    expect(requests.map((request) => request.follow_redirects)).toEqual([true, false])
  })

  test('sends a form with the separator its header names', async () => {
    const requests = await answering()
    const form = new FormData()
    form.append('family', 'Inter')
    await tauriFetch(SITE, { method: 'POST', body: form })

    const type = requests[0].headers?.find(({ name }) => name === 'content-type')?.value ?? ''
    const [, separator] = type.split('boundary=')
    expect(separator).toBeTruthy()
    const body = text(requests[0].body)
    expect(body).toStartWith(`--${separator}`)
    expect(body).toMatch(/name="family"\s+Inter/)
  })

  test.each([204, 205, 304])('has no body when the server says so with %i', async (status) => {
    await answering({ status, headers: [{ name: 'etag', value: '1' }], body: [], url: SITE })
    const response = await tauriFetch(SITE)
    expect(response.status).toBe(status)
    expect(response.headers.get('etag')).toBe('1')
    // A browser refuses to build such an answer around a body, even an empty one.
    expect(response.body).toBeNull()
  })

  test('is not sent once cancelled, and stops waiting when cancelled later', async () => {
    const sent = createDeferred<string>()
    const desktop = await fakeDesktop({
      proxy_http_request: () => {
        sent.resolve('sent')
        return createDeferred<string>().promise
      }
    })
    await expect(tauriFetch(SITE, { signal: AbortSignal.abort() })).rejects.toHaveProperty(
      'name',
      'AbortError'
    )
    expect(desktop.calls).toEqual([])

    const cancel = new AbortController()
    const waiting = tauriFetch(SITE, { signal: cancel.signal })
    await sent.promise
    cancel.abort()
    await expect(waiting).rejects.toHaveProperty('name', 'AbortError')
    expect(desktop.calls).toHaveLength(1)
  })
})

describe('a message to the main process itself', () => {
  test('goes straight there, or it would ask the main process to send itself a message', async () => {
    const desktop = await fakeDesktop({})
    const sent: unknown[] = []
    const direct = createTauriFetch({
      nativeFetch: async (input) => {
        sent.push(input)
        return new Response('direct')
      }
    })
    const messages = [
      'ipc://localhost/command',
      'http://ipc.localhost/command',
      new URL('https://ipc.localhost/command'),
      new Request('http://ipc.localhost/command')
    ]
    for (const message of messages) expect(await (await direct(message)).text()).toBe('direct')
    expect(sent).toEqual(messages)
    expect(desktop.calls).toEqual([])
  })

  test('is not mistaken for a site with a look-alike address', async () => {
    const requests = await answering()
    const sites = ['https://ipc.localhost.site.test/', 'https://site.test/ipc.localhost']
    for (const site of sites) await createTauriFetch({ nativeFetch: refuse })(site)
    expect(requests.map(({ url }) => url)).toEqual(sites)
  })
})

describe('an answer read while the server writes it', () => {
  /** A server that has written `written` and says what comes next when told to. */
  async function writing(...written: string[]) {
    const next = createDeferred<ProxyHttpStreamRead>()
    const opened: ProxyHttpStreamRequest[] = []
    const desktop = await fakeDesktop({
      proxy_http_stream_open: ({ request }: { request: ProxyHttpStreamRequest }) => {
        opened.push(request)
        return { status: 200, headers: [{ name: 'x-kind', value: 'stream' }], url: SITE }
      },
      proxy_http_stream_read: () => {
        const chunk = written.shift()
        return chunk === undefined ? next.promise : { done: false, chunk: bytes(chunk) }
      },
      proxy_http_stream_cancel: null
    })
    return { desktop, opened, next }
  }

  async function open(options: { timeoutMs?: number } = {}, signal?: AbortSignal) {
    const response = await createTauriFetch({ stream: true, ...options })(SITE, { signal })
    const body = response.body?.getReader()
    if (!body) throw new Error('The answer has no body')
    const read = async () => {
      const { value } = await body.read()
      return value && text([...value])
    }
    return { response, read }
  }

  test('comes piece by piece until the server is done', async () => {
    const { desktop, opened, next } = await writing('one', 'two')
    const { response, read } = await open({ timeoutMs: 300_000 })
    expect(response.headers.get('x-kind')).toBe('stream')
    // The server may write for long, as long as it does not fall silent.
    expect(opened).toEqual([expect.objectContaining({ idle_timeout_ms: 300_000 })])
    expect(opened[0]).not.toHaveProperty('timeout_ms')

    expect([await read(), await read()]).toEqual(['one', 'two'])
    const last = read()
    next.resolve({ done: true })
    expect(await last).toBeUndefined()
    expect(desktop.commands()).not.toContain('proxy_http_stream_cancel')
  })

  test('is dropped by the main process too, once, when cancelled', async () => {
    const { desktop, opened } = await writing('one')
    const cancel = new AbortController()
    const { read } = await open({}, cancel.signal)
    await read()
    const waiting = read()
    const reason = new Error('Enough')
    cancel.abort(reason)

    await expect(waiting).rejects.toBe(reason)
    await Bun.sleep(0)
    expect(desktop.calls.filter(({ command }) => command.endsWith('cancel'))).toEqual([
      { command: 'proxy_http_stream_cancel', args: { id: opened[0].id } }
    ])
  })
})

describe('work that cannot be cancelled', () => {
  test('is waited for as long as nobody cancels', async () => {
    const { signal } = new AbortController()
    expect(await withAbortSignal(Promise.resolve('done'), signal)).toBe('done')
  })

  test.each(['before', 'while'])('is left alone if cancelled %s it runs', async (when) => {
    const cancel = new AbortController()
    const reason = new Error('Enough')
    const work = createDeferred<string>()
    if (when === 'before') cancel.abort(reason)
    const waiting = withAbortSignal(work.promise, cancel.signal)
    cancel.abort(reason)
    await expect(waiting).rejects.toBe(reason)
    // It may still fail later, which is nobody's concern by then.
    work.reject(new Error('Too late'))
    await Bun.sleep(0)
  })
})
