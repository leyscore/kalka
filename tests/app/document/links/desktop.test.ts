import { describe, expect, test } from 'bun:test'

import { openDesktopLink, type DesktopLink } from '@/app/document/links/desktop'

interface World {
  /** Documents open in tabs. */
  tabs?: string[]
  /** Tabs that close before they can be shown. */
  closing?: string[]
  /** What the person picks. */
  picked?: string[]
  /** How this computer compares names. */
  ignoresCase?: boolean
  layers?: string[]
  search?: () => Promise<boolean>
}

const BUTTON: DesktopLink = { path: 'web/design/Kit.pen', node: 'Button/Large' }

/** Follows a link and tells, in order, what was done and what the person read. */
async function follow(link: DesktopLink, world: World): Promise<string[]> {
  const { tabs = [], closing = [], picked = [], layers = [], ignoresCase = false } = world
  const done: string[] = []
  const parts = (path: string) => (ignoresCase ? path.toLowerCase() : path).split(/[\\/]/)
  await openDesktopLink(
    link,
    {
      openPaths: () => tabs,
      async selectByName(name) {
        done.push(`select ${name}`)
        return world.search ? world.search() : layers.includes(name)
      },
      notify: (message, level) => done.push(`${level}: ${message}`)
    },
    {
      choosePaths: async () => {
        done.push('pick')
        return picked
      },
      openPath: async (path) => void done.push(`open ${path}`),
      activateTab: async (path) => {
        done.push(`show ${path}`)
        return !closing.includes(path)
      },
      async endsWith(path, relative) {
        const wanted = parts(relative)
        return parts(path).slice(-wanted.length).join('/') === wanted.join('/')
      }
    }
  )
  return done
}

describe('following a kalka:// link', () => {
  test('shows the tab that has the file, without reading it again, then the layer', async () => {
    const world = {
      tabs: ['/other/Kit.pen', '/work/site/web/design/Kit.pen', '/copy/web/design/Kit.pen'],
      layers: ['Button/Large']
    }
    expect(await follow(BUTTON, world)).toEqual([
      'show /work/site/web/design/Kit.pen',
      'select Button/Large'
    ])
  })

  test('compares whole names, as this computer compares them', async () => {
    const link = { path: 'design/kit.pen' }
    expect(await follow(link, { tabs: ['/work/redesign/kit.pen'] })).toContain('pick')
    expect(await follow(link, { tabs: ['/work/Design/Kit.pen'] })).toContain('pick')
    expect(await follow(link, { tabs: ['/work/Design/Kit.pen'], ignoresCase: true })).toEqual([
      'show /work/Design/Kit.pen'
    ])
    expect(await follow(link, { tabs: ['C:\\work\\design\\kit.pen'] })).toEqual([
      'show C:\\work\\design\\kit.pen'
    ])
  })

  test('opens the file when its tab closed meanwhile', async () => {
    const path = '/work/web/design/Kit.pen'
    expect(await follow({ path: BUTTON.path }, { tabs: [path], closing: [path] })).toEqual([
      `show ${path}`,
      `open ${path}`
    ])
  })

  test('asks for a file that no tab has, and opens the one picked, never the path of the link', async () => {
    const picked = ['/found/web/design/Kit.pen']
    const [notice, ...rest] = await follow(BUTTON, { picked, layers: ['Button/Large'] })
    expect(notice).toStartWith('info: ')
    expect(notice).toContain('web/design/Kit.pen')
    expect(rest).toEqual(['pick', 'open /found/web/design/Kit.pen', 'select Button/Large'])
  })

  test('opens nothing when another file is picked, or none, and says which it was', async () => {
    const other = await follow(BUTTON, { picked: ['/found/Other.pen'] })
    const none = await follow(BUTTON, {})
    expect(other).toHaveLength(3)
    expect(other[2]).toContain('web/design/Kit.pen')
    expect(none[2]).toBe('info: Link cancelled: no file was chosen.')
  })

  test('tells a layer that is missing from a search that failed', async () => {
    const tabs = ['/work/web/design/Kit.pen']
    const missing = await follow(BUTTON, { tabs })
    expect(missing[2]).toStartWith('info: ')
    expect(missing[2]).toContain('Button/Large')
    const failed = await follow(BUTTON, {
      tabs,
      search: () => Promise.reject(new Error('The page did not load'))
    })
    expect(failed[2]).toStartWith('error: ')
    expect(failed[2]).toContain('The page did not load')
  })

  test('quotes no more than a line of a link', async () => {
    const [notice] = await follow({ path: `${'long/'.repeat(1000)}Kit.pen` }, {})
    expect(notice.length).toBeLessThan(250)
  })
})
