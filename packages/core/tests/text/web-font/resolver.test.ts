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
