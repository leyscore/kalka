import { describe, expect, test } from 'bun:test'

import { EditorPagePool, type PageLauncher } from '#mcp/hosted/index'

function launcher() {
  const events: string[] = []
  const pages: PageLauncher<string> = {
    open: async (id) => {
      events.push(`open ${id}`)
      return `page:${id}`
    },
    close: async (page) => {
      events.push(`close ${page}`)
    }
  }
  return { events, pages }
}

const wait = (ms: number) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, ms)
  })

describe('editor page pool', () => {
  test('opens a page on first use and reuses it', async () => {
    const { events, pages } = launcher()
    const pool = new EditorPagePool(pages, { idleMs: 1000 })
    expect(await pool.use('a', async (page) => page)).toBe('page:a')
    expect(await pool.use('a', async (page) => page)).toBe('page:a')
    expect(events).toEqual(['open a'])
    await pool.closeAll()
  })

  test('closes a page once it has been idle', async () => {
    const { events, pages } = launcher()
    const pool = new EditorPagePool(pages, { idleMs: 20 })
    await pool.use('a', async () => undefined)
    await wait(60)
    expect(events).toEqual(['open a', 'close page:a'])
    expect(pool.open).toEqual([])
  })

  test('keeps a page open while a task runs on it', async () => {
    const { events, pages } = launcher()
    const pool = new EditorPagePool(pages, { idleMs: 10 })
    await pool.use('a', () => wait(40))
    expect(events).toEqual(['open a'])
    await pool.closeAll()
  })

  test('closes the least recently used idle page past the limit', async () => {
    const { events, pages } = launcher()
    const pool = new EditorPagePool(pages, { idleMs: 1000, maxPages: 2 })
    await pool.use('a', async () => undefined)
    await pool.use('b', async () => undefined)
    await pool.use('a', async () => undefined)
    await pool.use('c', async () => undefined)
    expect(events).toEqual(['open a', 'open b', 'close page:b', 'open c'])
    expect(pool.open.sort()).toEqual(['a', 'c'])
    await pool.closeAll()
  })
})
