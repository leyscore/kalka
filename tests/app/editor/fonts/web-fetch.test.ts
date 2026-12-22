import { expect, test } from 'bun:test'

import { createWebFontFetch } from '@/app/editor/fonts/web-fetch'

import { fetchStub } from '#tests/helpers/fetch'

const MB = 1024 * 1024
const APP = 'http://127.0.0.1:4301'
const FONT = 'https://fonts.gstatic.com/s/geist.ttf'

/** What a font is fetched with, and the requests that got through. */
function setup(answer: () => Response = () => new Response('font')) {
  const requests: Request[] = []
  const fetchFont = createWebFontFetch(
    fetchStub(async (input, init) => {
      requests.push(new Request(input, init))
      return answer()
    }),
    APP
  )
  return { requests, fetchFont }
}

test.each([
  ['https://example.com/geist.ttf'],
  ['http://fonts.gstatic.com/geist.ttf'],
  ['https://fonts.gstatic.com.example.com/geist.ttf'],
  ['http://127.0.0.1:4302/geist.ttf']
])('asks no one but the font services: %s', async (url) => {
  const { requests, fetchFont } = setup()
  await expect(fetchFont(url)).rejects.toThrow('Unsupported web font host')
  expect(requests).toEqual([])
})

test('gives the font as the service answered', async () => {
  const headers = { 'content-type': 'font/ttf' }
  const { fetchFont } = setup(() => new Response('font', { status: 203, headers }))
  const response = await fetchFont(FONT)
  expect(response.status).toBe(203)
  expect(response.headers.get('content-type')).toBe('font/ttf')
  expect(await response.text()).toBe('font')
})

test.each([
  ['says it is', () => new Response(null, { headers: { 'content-length': String(9 * MB) } })],
  ['turns out to be', () => new Response(new Uint8Array(8 * MB + 1))]
])('refuses an answer that %s too large', async (_, answer) => {
  await expect(setup(answer).fetchFont(FONT)).rejects.toThrow('size limit')
})

test('the app may send itself files of any size', async () => {
  const headers = { 'content-length': String(36 * MB) }
  const { fetchFont } = setup(() => new Response('design', { headers }))
  expect(await (await fetchFont(`${APP}/shop.fig`)).text()).toBe('design')
})

test('a download can be stopped', async () => {
  const { requests, fetchFont } = setup()
  const stop = new AbortController()
  await fetchFont(FONT, { signal: stop.signal })
  stop.abort()
  expect(requests[0].signal.aborted).toBe(true)
})
