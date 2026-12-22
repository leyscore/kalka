import { describe, expect, test } from 'bun:test'

import { inScratchFolder, type Files } from '@kalka/package-artifacts-tools/scratch'

import { linkErrors } from '../src/links.ts'
import { openSite, type Site } from '../src/pages.ts'
import { redirectErrors } from '../src/redirects.ts'
import { sidebarErrors } from '../src/sidebars.ts'

/** Checks a site made of `files`, which has `page`, `guide/` and a picture besides them. */
function onSite<Result>(files: Files, check: (site: Site) => Promise<Result>): Promise<Result> {
  const pages = { 'page.md': '# Page', 'guide/index.md': '# Guide', 'guide/start.md': '# Start' }
  return inScratchFolder({ ...pages, ...files }, async (folder) => check(await openSite(folder)))
}

test('pages are the Markdown files, except those of dependencies and of VitePress', async () => {
  const files = { 'node_modules/x/README.md': '', '.vitepress/notes.md': '', 'public/a.txt': '' }
  expect(await onSite(files, async ({ pages }) => pages)).toEqual([
    'guide/index.md',
    'guide/start.md',
    'page.md'
  ])
})

describe('links', () => {
  test.each([
    ['a page', '/page'],
    ['a page with its extension', './page.md'],
    ['a folder', '/guide/'],
    ['a relative page', 'guide/start#first'],
    ['a section', '#here'],
    ['another site', 'https://kalka.design'],
    ['another site, any protocol', '//kalka.design'],
    ['an address to write to', 'mailto:hello@kalka.design'],
    ['a picture from elsewhere', '/images/canvas.webp']
  ])('may lead to %s', async (_case, link) => {
    expect(await onSite({ 'index.md': `[A](${link})` }, linkErrors)).toEqual([])
  })

  test('must lead somewhere', async () => {
    const files = {
      'guide/more.md': '[A](./missing) [B][b] [C](../page) [D](start?x=1)\n\n[b]: /gone.md',
      'index.md': '[E](/guide/none/)'
    }
    expect(await onSite(files, linkErrors)).toEqual([
      "guide/more.md links to missing target './missing'.",
      "guide/more.md links to missing target '/gone.md'.",
      "index.md links to missing target '/guide/none/'."
    ])
  })

  test('are not looked for in code', async () => {
    const code = '`[a](/missing)`\n\n```ts\nlist[0](missing)\n[b](/missing)\n```'
    expect(await onSite({ 'index.md': code }, linkErrors)).toEqual([])
  })
})

test('sidebars lead to pages, however deep the entry is', async () => {
  const sidebar = [
    { link: '/page' },
    { items: [{ link: '/guide/' }, { items: [{ link: '/gone' }, { link: '/gone' }] }] },
    { link: 'https://kalka.design' }
  ]
  expect(await onSite({}, async (site) => sidebarErrors(site, sidebar))).toEqual([
    "Sidebar links to missing page '/gone'."
  ])
})

describe('redirects', () => {
  const errorsOf = (...lines: string[]) =>
    onSite({ 'public/_redirects': lines.join('\n') }, redirectErrors)

  test('send old addresses to pages', async () => {
    expect(await errorsOf('/old /page 301', '/older /guide/', '/oldest /guide/start 308')).toEqual(
      []
    )
  })

  test('cannot repeat, hide a page, lose their target or invent a status', async () => {
    expect(await errorsOf('/page /missing', '/page /guide/ 301', '/bad /page 999')).toEqual([
      "Redirect source '/page' still has a page and would shadow it.",
      "Redirect '/page' targets missing page '/missing'.",
      "Redirect '/page' is duplicated.",
      "Redirect source '/page' still has a page and would shadow it.",
      "Redirect '/bad' has unsupported status '999'."
    ])
  })

  test('must have a file', async () => {
    const [error] = await onSite({}, redirectErrors)
    expect(error).toContain('Missing redirects file')
  })
})
