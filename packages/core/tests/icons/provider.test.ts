import { describe, expect, test } from 'bun:test'

import { createIconifyAPIClient } from '#core/icons/api'
import { createIconifyProvider } from '#core/icons/provider'

/** What the fake icon service answers, by path. */
const ANSWERS: Record<string, unknown> = {
  '/collections': {
    shapes: { name: 'Plain Shapes', total: 3, category: 'General', license: { title: 'MIT' } },
    brands: { name: 'Brands', total: 9, palette: true },
    old: { name: 'Old Shapes', total: 1, hidden: true }
  },
  '/collection': {
    uncategorized: ['square'],
    categories: { Long: ['banner', 'square'], Containers: ['box'] }
  },
  '/shapes.json': {
    prefix: 'shapes',
    width: 24,
    height: 24,
    icons: {
      square: { body: '<path fill="currentColor" d="M2 2h20v20H2z"/>' },
      banner: { body: '<path fill="currentColor" d="M0 0h32v16H0z"/>', width: 32, height: 16 }
    },
    aliases: { box: { parent: 'square' } }
  }
}

/** The icons of the fake service, the requests it got, and the paths where it is down. */
function open({ down = [] }: { down?: string[] } = {}) {
  const broken = new Set(down)
  const asked: string[] = []
  const answer = async (request: RequestInfo | URL) => {
    const { pathname, search } = new URL(request instanceof Request ? request.url : request)
    asked.push(`${pathname}${search}`)
    return broken.has(pathname)
      ? new Response(null, { status: 500 })
      : Response.json(ANSWERS[pathname])
  }
  const client = createIconifyAPIClient(answer as typeof fetch, 'https://icons.test')
  return { icons: createIconifyProvider(client), asked, repair: () => broken.clear() }
}

describe('previews', () => {
  test('are in the box of each icon and leave the color to the page', async () => {
    const { icons } = open()
    const found = await icons.previews([
      'shapes:square',
      'shapes:banner',
      'shapes:box',
      'shapes:unknown'
    ])
    const { 'shapes:square': square, 'shapes:banner': banner, ...rest } = Object.fromEntries(found)

    expect(square).toContain('fill="currentColor"')
    expect(banner).toContain('viewBox="0 0 32 16"')
    // Another name for an icon shows that icon, and a name that no icon has shows nothing.
    expect(rest).toEqual({ 'shapes:box': square })
  })

  test('must say which set an icon is from', async () => {
    await expect(open().icons.previews(['square'])).rejects.toThrow('prefix:name')
  })
})

describe('the service is asked', () => {
  test('once for the preview and the drawing of the same icons', async () => {
    const { icons, asked } = open()
    const names = ['shapes:square', 'shapes:banner']
    await icons.previews(names)
    const drawn = await icons.icons(names, 48)

    expect(drawn.get('shapes:banner')).toMatchObject({ name: 'banner', width: 48 })
    expect(asked).toHaveLength(1)
  })

  test('once by loads that overlap, and never again for an icon it does not have', async () => {
    const { icons, asked } = open()
    const previews = icons.previews(['shapes:square', 'shapes:unknown'])
    await Promise.all([previews, icons.icons(['shapes:square'], 24)])
    await icons.previews(['shapes:unknown'])

    expect(asked).toHaveLength(1)
  })

  test('for a hundred icons at a time', async () => {
    const { icons, asked } = open()
    await icons.previews(Array.from({ length: 250 }, (_, number) => `shapes:shape-${number}`))

    expect(asked).toHaveLength(3)
  })

  test('again for icons it failed to give', async () => {
    const { icons, asked, repair } = open({ down: ['/shapes.json'] })
    await expect(icons.previews(['shapes:square'])).rejects.toThrow('500')

    repair()
    expect([...(await icons.previews(['shapes:square'])).keys()]).toEqual(['shapes:square'])
    expect(asked).toHaveLength(2)
  })

  test('again for the sets it failed to list', async () => {
    const { icons, repair } = open({ down: ['/collections'] })
    await expect(icons.collections()).rejects.toThrow('500')

    repair()
    expect(await icons.collections()).toHaveLength(2)
  })
})

test('the list of sets has those still in use, and is asked for once', async () => {
  const { icons, asked } = open()
  await icons.collections()
  const [shapes, brands, ...others] = await icons.collections()

  expect(shapes).toEqual({
    prefix: 'shapes',
    name: 'Plain Shapes',
    total: 3,
    category: 'General',
    license: 'MIT',
    multicolor: false
  })
  expect(brands).toEqual({
    prefix: 'brands',
    name: 'Brands',
    total: 9,
    category: null,
    license: null,
    multicolor: true
  })
  expect(others).toEqual([])
  expect(asked).toEqual(['/collections'])
})

test('a set lists each of its icons once, those in no category first', async () => {
  const { icons, asked } = open()
  await icons.browse('shapes')

  expect(await icons.browse('shapes')).toEqual(['shapes:square', 'shapes:banner', 'shapes:box'])
  expect(asked).toEqual(['/collection?prefix=shapes'])
})
