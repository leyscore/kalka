import { describe, expect, test } from 'bun:test'

import {
  normalizedCoverageText,
  WebFontResolver,
  webFontSubsetsForText
} from '#core/text/web-fonts'

/** A resolver whose requests to Google wait until they are answered, and what it asked for. */
function waitingResolver() {
  const requests: string[] = []
  const asked = Promise.withResolvers<undefined>()
  const answer = Promise.withResolvers<Response>()
  const resolver = new WebFontResolver()
  resolver.setEnabled({ google: true })
  resolver.setRemoteFetch((url) => {
    requests.push(url)
    asked.resolve(undefined)
    return answer.promise.then((response) => response.clone())
  })
  const nothing = JSON.stringify({ familyMetadataList: [] })
  return {
    resolver,
    requests,
    asked: asked.promise,
    answer: () => answer.resolve(new Response(nothing))
  }
}

describe('a font request that is no longer wanted', () => {
  test('ends at once while its service has not answered', async () => {
    const { resolver, asked, answer } = waitingResolver()
    const abort = new AbortController()
    const loading = resolver.fetchFont(['Inter'], 'Regular', '', abort.signal)
    await asked
    abort.abort()
    await expect(loading).rejects.toHaveProperty('name', 'AbortError')
    answer()
  })

  test('ends at once while it waits for another one', async () => {
    const { resolver, asked, answer } = waitingResolver()
    const listing = resolver.listFamilies('google')
    await asked
    const abort = new AbortController()
    const queued = resolver.fetchFont(['Inter'], 'Regular', '', abort.signal)
    abort.abort()
    await expect(queued).rejects.toHaveProperty('name', 'AbortError')
    answer()
    await listing
  })
})

test('a font comes while the list of another service is still on its way', async () => {
  const resolver = new WebFontResolver()
  resolver.setEnabled({ google: true, fontsource: true })
  const listAsked = Promise.withResolvers<undefined>()
  const list = Promise.withResolvers<Response>()
  const file = 'https://fonts.gstatic.com/lora.ttf'
  const lora = { family: 'Lora', fonts: { 400: {} }, axes: [] }
  const css = `/* latin */ @font-face { font-family: 'Lora'; font-weight: 400; src: url(${file}) format('truetype'); }`
  resolver.setRemoteFetch(async (url) => {
    const { hostname } = new URL(url)
    if (hostname === 'api.fontsource.org') {
      listAsked.resolve(undefined)
      return list.promise.then((response) => response.clone())
    }
    if (hostname === 'fonts.google.com') return Response.json({ familyMetadataList: [lora] })
    if (hostname === 'fonts.googleapis.com') return new Response(css)
    return new Response(url === file ? 'glyphs' : null, { status: url === file ? 200 : 404 })
  })
  const listing = resolver.listFamilies('fontsource')
  await listAsked.promise
  const font = await Promise.race([resolver.fetchFont(['Lora'], 'Regular'), Bun.sleep(1000)])
  list.resolve(Response.json([]))
  await listing
  expect(font).toMatchObject({ provider: 'google' })
})

test('only requests to font services take their route', async () => {
  const { resolver, requests, asked, answer } = waitingResolver()
  const appFetch = globalThis.fetch
  const direct: string[] = []
  globalThis.fetch = Object.assign(
    (input: RequestInfo | URL) => {
      direct.push(input instanceof Request ? input.url : input.toString())
      return Promise.resolve(new Response('{}'))
    },
    { preconnect: appFetch.preconnect }
  )
  try {
    const listing = resolver.listFamilies('google')
    await asked
    await fetch('https://cloud.example.com/api/session')
    answer()
    await listing
  } finally {
    globalThis.fetch = appFetch
  }
  expect(direct).toEqual(['https://cloud.example.com/api/session'])
  expect(requests.length).toBeGreaterThan(0)
  expect(requests).not.toContain('https://cloud.example.com/api/session')
})

test('the characters asked for are each named once, in one order', () => {
  expect(normalizedCoverageText('界A界𠀀A')).toBe(normalizedCoverageText('A界𠀀'))
  expect(Array.from(normalizedCoverageText('𠀀'))).toEqual(['𠀀'])
})

test('a text asks for the subsets of its scripts', () => {
  expect(webFontSubsetsForText('Hello')).not.toContain('arabic')
  expect(webFontSubsetsForText('مرحبا')).toContain('arabic')
  expect(webFontSubsetsForText('한글')).toContain('korean')
  expect(webFontSubsetsForText('かな')).toContain('japanese')
  const han = webFontSubsetsForText('你好')
  for (const subset of ['chinese-simplified', 'chinese-traditional', 'japanese'])
    expect(han).toContain(subset)
})
