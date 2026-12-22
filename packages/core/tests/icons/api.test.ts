import { expect, test } from 'bun:test'

import { createIconifyAPIClient } from '#core/icons/api'

/** A client whose API answers every request with `answer`, and the requests it made. */
function clientAnswering(answer: () => Response) {
  const asked: string[] = []
  const fetcher = async (input: RequestInfo | URL, init?: RequestInit) => {
    const { method, url } = new Request(input, init)
    asked.push(`${method} ${url}`)
    return answer()
  }
  const client = createIconifyAPIClient(
    Object.assign(fetcher, { preconnect: fetch.preconnect }),
    'https://icons.test'
  )
  return { client, asked }
}

const unavailable = () => new Response('Unavailable', { status: 503 })

test('icons of a set are asked for in one request', async () => {
  const { client, asked } = clientAnswering(() =>
    Response.json({ prefix: 'lucide', icons: { home: { body: '<path/>' } } })
  )

  const set = await client.fetchCollection('lucide', ['home', 'search'])
  expect(set).toEqual({ prefix: 'lucide', icons: { home: { body: '<path/>' } } })
  expect(asked).toEqual(['GET https://icons.test/lucide.json?icons=home,search'])
})

test('a search is sent with its limit and its set, and keeps no more icons than the limit', async () => {
  const { client, asked } = clientAnswering(() =>
    Response.json({ icons: ['a:1', 'a:2', 'a:3'], total: 30, collections: { a: {} } })
  )

  expect(await client.search('arrow left', { limit: 2, prefix: 'a' })).toEqual<unknown>({
    icons: ['a:1', 'a:2'],
    total: 30,
    collections: { a: {} }
  })
  const { pathname, searchParams } = new URL(asked[0].replace('GET ', ''))
  expect(pathname).toBe('/search')
  expect(Object.fromEntries(searchParams)).toEqual({ query: 'arrow left', limit: '2', prefix: 'a' })
})

test('a search without a limit keeps five icons', async () => {
  const icons = Array.from({ length: 9 }, (_, index) => `a:${index}`)
  const { client } = clientAnswering(() => Response.json({ icons, total: 9, collections: {} }))

  expect((await client.search('arrow')).icons).toEqual(icons.slice(0, 5))
})

test('a refused request says what was asked, and is not sent again', async () => {
  const { client, asked } = clientAnswering(unavailable)

  await expect(client.fetchCollection('lucide', ['home'])).rejects.toThrow(
    'Iconify API error: 503 for prefix "lucide"'
  )
  await expect(client.search('home')).rejects.toThrow('Iconify search error: 503')
  expect(asked).toHaveLength(2)
})
