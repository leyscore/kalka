import { afterEach, describe, expect, test } from 'bun:test'

import { readBoundedBody } from '@/app/document/io/web/body'
import { openBrowserFileFromURL } from '@/app/shell/menu/files'

import { fetchStub } from '#tests/helpers/fetch'

const LIMIT = 1024 * 1024

/** A reply that arrives in pieces of these sizes, and whether it was given up before its end. */
function reply(sizes: number[], headers: Record<string, string> = {}) {
  const left = [...sizes]
  const state = { cancelled: false }
  const body = new ReadableStream<Uint8Array>(
    {
      pull(controller) {
        const size = left.shift()
        if (size === undefined) controller.close()
        else controller.enqueue(new Uint8Array(size).fill(sizes.length - left.length))
      },
      cancel() {
        state.cancelled = true
      }
    },
    { highWaterMark: 0 }
  )
  return { response: new Response(body, { headers }), left, state }
}

/** Reads the reply; returns its error and how often it was reported too large. */
async function refuse(response: Response, sizeError?: string) {
  let exceeded = 0
  const read = readBoundedBody(response, LIMIT, { onExceeded: () => exceeded++, sizeError })
  const error = await read.then(
    () => null,
    (reason: unknown) => (reason instanceof Error ? reason.message : String(reason))
  )
  return { error, exceeded }
}

describe('reading a reply of limited size', () => {
  test('keeps every byte in order, up to the limit exactly', async () => {
    expect([...(await readBoundedBody(reply([2, 1, 3]).response, LIMIT))]).toEqual([
      1, 1, 2, 3, 3, 3
    ])
    const full = await readBoundedBody(reply([LIMIT - 1, 1]).response, LIMIT)
    expect(full.byteLength).toBe(LIMIT)
  })

  test('stops at the first byte too many, leaving the rest unread', async () => {
    const { response, left, state } = reply([LIMIT, 1, LIMIT, LIMIT, LIMIT])
    expect(await refuse(response)).toEqual({ error: 'exceeds 1 MiB', exceeded: 1 })
    expect(state.cancelled).toBe(true)
    expect(left.length).toBeGreaterThan(0)
  })

  test('believes a Content-Length that says too much, not one that says little', async () => {
    const honest = reply([10], { 'Content-Length': String(LIMIT + 1) })
    expect(await refuse(honest.response)).toEqual({ error: 'exceeds 1 MiB', exceeded: 1 })
    expect(honest.left).toHaveLength(1)
    const lying = reply([LIMIT, LIMIT], { 'Content-Length': '1' })
    expect(await refuse(lying.response)).toEqual({ error: 'exceeds 1 MiB', exceeded: 1 })
  })

  test("says what the caller calls it, and passes on the reply's own failure", async () => {
    const large = await refuse(reply([LIMIT + 1]).response, 'The drawing is too large')
    expect(large.error).toBe('The drawing is too large')
    const broken = new Response(
      new ReadableStream({
        pull: () => Promise.reject(new Error('The connection was lost'))
      })
    )
    expect(await refuse(broken)).toEqual({ error: 'The connection was lost', exceeded: 0 })
  })
})

const realFetch = globalThis.fetch
afterEach(() => {
  globalThis.fetch = realFetch
})

test('a link whose reply is empty opens no blank document', async () => {
  globalThis.fetch = fetchStub(async () => new Response(null))
  const opening = openBrowserFileFromURL(new URL('https://example.com/poster.pen'))
  await expect(opening).rejects.toThrow('carried no body')
})
