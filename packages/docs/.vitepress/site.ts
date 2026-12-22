import type { HeadConfig, TransformPageContext, UserConfig } from 'vitepress'

type PageData = Parameters<NonNullable<UserConfig['transformPageData']>>[0]

/** Where the site is meant to live; it is not deployed yet. */
export const ADDRESS = 'https://docs.kalka.design'
export const TITLE = 'Kalka developer docs'

const icon = (attributes: Record<string, string>): HeadConfig => [
  'link',
  { rel: 'icon', ...attributes }
]
const textVersion = (name: string): HeadConfig => [
  'link',
  { rel: 'alternate', type: 'text/plain', title: name, href: `/${name}` }
]
const property = (name: string, content: string): HeadConfig => [
  'meta',
  { property: name, content }
]
const named = (name: string, content: string): HeadConfig => ['meta', { name, content }]

/** What every page's head holds. */
export const HEAD: HeadConfig[] = [
  icon({ href: '/favicon.ico', sizes: 'any' }),
  icon({ type: 'image/png', href: '/brand/favicon-96x96.png', sizes: '96x96' }),
  icon({ type: 'image/svg+xml', href: '/brand/favicon.svg' }),
  ['link', { rel: 'apple-touch-icon', href: '/apple-touch-icon.png' }],
  textVersion('llms.txt'),
  textVersion('llms-full.txt'),
  property('og:type', 'website'),
  property('og:site_name', TITLE),
  named('twitter:card', 'summary'),
  named('twitter:site', '@bedleybuilds')
]

/** Where a Markdown file is served, without a trailing slash. */
export function addressOf(file: string): string {
  const page = file.replace(/(^|\/)index\.md$/, '').replace(/\.md$/, '')
  return page === '' ? ADDRESS : `${ADDRESS}/${page}`
}

/** Adds to a page's head what search engines and link previews read about it. */
export function describePage(
  { relativePath, title, description, frontmatter }: PageData,
  _context?: TransformPageContext
): void {
  const address = addressOf(relativePath)
  const head: HeadConfig[] = [
    ['link', { rel: 'canonical', href: address }],
    property('og:url', address),
    property('og:locale', 'en_US')
  ]
  if (title) {
    const heading = `${title} — Kalka`
    head.push(property('og:title', heading), named('twitter:title', heading))
  }
  if (description) {
    head.push(
      property('og:description', description),
      named('twitter:description', description),
      named('description', description)
    )
  }
  frontmatter.head = [...(frontmatter.head ?? []), ...head]
}
