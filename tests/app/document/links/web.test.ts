import { afterEach, beforeEach, describe, expect, spyOn, test, type Mock } from 'bun:test'

import { followWebLink, readWebLink, withoutWebLinkParams } from '@/app/document/links/web'

const KIT = 'https://files.example.com/design/Kit.pen'
const queryFor = (file: string, rest = '') => `?file=${encodeURIComponent(file)}${rest}`

let warnings: Mock<typeof console.warn>
beforeEach(() => {
  warnings = spyOn(console, 'warn').mockImplementation(() => undefined)
})
afterEach(() => {
  warnings.mockRestore()
})

describe('a file link in the address bar', () => {
  test('names an https .pen or .fig file and, if it likes, a layer', () => {
    expect(readWebLink(queryFor(KIT, '&node=Button%2FLarge'))).toEqual({
      file: new URL(KIT),
      node: 'Button/Large'
    })
    expect(readWebLink(queryFor('https://example.com/a.FIG', '&node='))).toEqual({
      file: new URL('https://example.com/a.FIG'),
      node: undefined
    })
  })

  test.each([
    'http://example.com/a.pen',
    'file:///etc/passwd.pen',
    'design/Kit.pen',
    'https://example.com/a.svg',
    'https://example.com/a.svg?as=.pen'
  ])('refuses %s and leaves a word in the console', (address) => {
    expect(readWebLink(queryFor(address))).toBeNull()
    expect(warnings).toHaveBeenCalledTimes(1)
  })

  test('is absent, with nothing said, when no file is named', () => {
    for (const search of ['', '?node=Button', '?file=&node=Button'])
      expect(readWebLink(search)).toBeNull()
    expect(warnings).not.toHaveBeenCalled()
  })

  test('is one address per document: no fragment, but the query the server reads', () => {
    expect(readWebLink(queryFor(`${KIT}?v=2#Card`))?.file.href).toBe(`${KIT}?v=2`)
  })

  test('gives a name written twice its last value, as the desktop does', () => {
    const search = `${queryFor('https://example.com/a.pen')}&${queryFor(KIT).slice(1)}&node=A&node=B`
    expect(readWebLink(search)).toEqual({ file: new URL(KIT), node: 'B' })
  })

  test('leaves the rest of the address when it is taken out', () => {
    expect(withoutWebLinkParams({ file: KIT, node: 'A', tab: '2', test: '' })).toEqual({
      tab: '2',
      test: ''
    })
  })
})

/** Follows the link of an address and tells, in order, what happened. */
async function follow(search: string, open: () => Promise<void>, select = async () => true) {
  const done: string[] = []
  await followWebLink(
    search,
    () => done.push('strip'),
    {
      selectByName: (name) => {
        done.push(`select ${name}`)
        return select()
      },
      notify: (message, level) => done.push(`${level}: ${message}`)
    },
    (file) => {
      done.push(`open ${file.href}`)
      return open()
    }
  )
  return done
}

const opens = () => Promise.resolve()

describe('following it', () => {
  test('takes it out of the address before the file is fetched', async () => {
    expect(await follow(queryFor(KIT, '&node=Card'), opens)).toEqual([
      'strip',
      `open ${KIT}`,
      'select Card'
    ])
  })

  test('takes a refused link out too, and leaves an address without one alone', async () => {
    expect(await follow(queryFor('http://example.com/a.pen'), opens)).toEqual(['strip'])
    expect(await follow('?tab=2', opens)).toEqual([])
  })

  test('a file that does not open is named by its site, and no layer is looked for', async () => {
    const done = await follow(queryFor(KIT, '&node=Card'), () =>
      Promise.reject(new Error('Failed to fetch'))
    )
    expect(done).toHaveLength(3)
    expect(done[2]).toStartWith('error: ')
    expect(done[2]).toContain('files.example.com')
    expect(done[2]).not.toContain('Kit.pen')
  })

  test('says that a layer is missing, and that a search failed', async () => {
    const search = queryFor(KIT, '&node=Card')
    const missing = await follow(search, opens, async () => false)
    expect(missing[3]).toStartWith('info: ')
    expect(missing[3]).toContain('Card')
    const failed = await follow(search, opens, () => Promise.reject(new Error('No such page')))
    expect(failed[3]).toStartWith('error: ')
    expect(failed[3]).toContain('No such page')
  })
})
