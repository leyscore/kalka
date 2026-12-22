import { describe, expect, test } from 'bun:test'

import { createIconifyAPIClient } from '#core/icons/api'
import { createIconifyProvider } from '#core/icons/provider'
import type { IconSearchResult } from '#core/icons/types'

const HOUSE = '<path fill="currentColor" d="M12 2L22 12V22H2V12Z"/>'
const HEART =
  '<path fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 21L3 12L7 5L12 9L17 5L21 12Z"/>'
const EYE =
  '<g fill="none" stroke="currentColor" stroke-width="1.5"><path d="M2 12L12 5L22 12L12 19Z"/><path d="M9 12L12 9L15 12"/></g>'

/** The icons each set of the fake API holds, all in a 24 px box. */
const SETS: Record<string, Record<string, string>> = {
  filled: { house: HOUSE, star: HOUSE },
  drawn: { heart: HEART, eye: EYE }
}

function provider() {
  const requests: URL[] = []
  const fetcher = async (input: RequestInfo | URL) => {
    const url = new URL(input instanceof Request ? input.url : input)
    requests.push(url)
    if (url.pathname === '/search')
      return Response.json({
        icons: ['filled:house', 'filled:star'],
        total: 2,
        collections: {}
      } satisfies IconSearchResult)
    const prefix = url.pathname.slice(1).replace('.json', '')
    const icons = Object.fromEntries(
      Object.entries(SETS[prefix]).map(([name, body]) => [name, { body }])
    )
    return Response.json({ prefix, width: 24, height: 24, icons })
  }
  const client = createIconifyAPIClient(fetcher as typeof fetch, 'https://icons.test')
  return { icons: createIconifyProvider(client), requests }
}

describe('icons drawn from a set', () => {
  test('a filled icon is an outline filled with the current color', async () => {
    const house = (await provider().icons.icons(['filled:house'], 24)).get('filled:house')

    expect(house).toMatchObject({ prefix: 'filled', name: 'house', width: 24, height: 24 })
    expect(house?.paths).toHaveLength(1)
    const [outline] = house?.paths ?? []
    expect(outline).toMatchObject({ fill: 'currentColor', stroke: null })
    expect(outline.vectorNetwork.vertices.map(({ x, y }) => [x, y])).toEqual([
      [12, 2],
      [22, 12],
      [22, 22],
      [2, 22],
      [2, 12]
    ])
    expect(outline.vectorNetwork.segments).toHaveLength(5)
  })

  test('a stroked icon keeps its stroke and what its ends look like', async () => {
    const heart = (await provider().icons.icons(['drawn:heart'], 24)).get('drawn:heart')

    expect(heart?.paths).toEqual([
      expect.objectContaining({
        fill: null,
        stroke: 'currentColor',
        strokeWidth: 2,
        strokeCap: 'round',
        strokeJoin: 'round'
      })
    ])
  })

  test('each path of a group takes the stroke of the group', async () => {
    const eye = (await provider().icons.icons(['drawn:eye'], 24)).get('drawn:eye')

    expect(eye?.paths.map(({ stroke, strokeWidth }) => [stroke, strokeWidth])).toEqual([
      ['currentColor', 1.5],
      ['currentColor', 1.5]
    ])
  })

  test('at twice the size, the points and the strokes are twice as far and as wide', async () => {
    const icons = await provider().icons.icons(['filled:house', 'drawn:heart'], 48)

    const house = icons.get('filled:house')
    expect([house?.width, house?.height]).toEqual([48, 48])
    expect(house?.paths[0].vectorNetwork.vertices[1]).toMatchObject({ x: 44, y: 24 })
    expect(icons.get('drawn:heart')?.paths[0].strokeWidth).toBe(4)
  })

  test('icons of several sets come together, without the ones no set has', async () => {
    const { icons, requests } = provider()
    const found = await icons.icons(['filled:house', 'drawn:heart', 'drawn:unknown'], 24)

    expect([...found.keys()]).toEqual(['filled:house', 'drawn:heart'])
    expect(requests).toHaveLength(2)
  })

  test('an icon asked for again is the same one', async () => {
    const { icons, requests } = provider()
    const [first, second] = [
      await icons.icons(['filled:house', 'filled:star'], 24),
      await icons.icons(['filled:house'], 24)
    ]

    expect(first.get('filled:house')).toBe(second.get('filled:house'))
    expect(requests).toHaveLength(1)
  })

  test('a name without its set is refused', async () => {
    await expect(provider().icons.icons(['house'], 24)).rejects.toThrow('prefix:name')
  })

  test('a search passes on what it was asked', async () => {
    const { icons, requests } = provider()

    expect(await icons.search('home', { limit: 1, prefix: 'filled' })).toEqual({
      icons: ['filled:house'],
      total: 2,
      collections: {}
    })
    expect(requests[0].searchParams.get('prefix')).toBe('filled')
  })
})
