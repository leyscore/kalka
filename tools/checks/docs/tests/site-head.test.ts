import { expect, test } from 'bun:test'

import { addressOf, describePage, type HEAD } from '#docs-config/site'

test.each([
  ['index.md', 'https://docs.kalka.design'],
  ['reference/cli.md', 'https://docs.kalka.design/reference/cli'],
  ['programmable/index.md', 'https://docs.kalka.design/programmable'],
  ['guides/reindex.md', 'https://docs.kalka.design/guides/reindex']
])('%s is served at %s', (file, address) => {
  expect(addressOf(file)).toBe(address)
})

test('a page says to search engines what it is, after what it says itself', () => {
  const own: (typeof HEAD)[number] = ['meta', { name: 'robots', content: 'noindex' }]
  const page = {
    relativePath: 'reference/cli.md',
    filePath: 'reference/cli.md',
    title: 'CLI',
    description: '',
    headers: [],
    frontmatter: { head: [own] }
  }
  describePage(page)
  const address = 'https://docs.kalka.design/reference/cli'
  expect(page.frontmatter.head).toEqual([
    own,
    ['link', { rel: 'canonical', href: address }],
    ['meta', { property: 'og:url', content: address }],
    ['meta', { property: 'og:locale', content: 'en_US' }],
    ['meta', { property: 'og:title', content: 'CLI — Kalka' }],
    ['meta', { name: 'twitter:title', content: 'CLI — Kalka' }]
  ])
})
