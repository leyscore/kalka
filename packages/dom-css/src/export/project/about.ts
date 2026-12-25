import { compact } from 'es-toolkit/array'

import type { ExportHTMLFile } from '../bundle'
import { plainValue, readPage, type PageNodes } from './nodes'
import type { ProjectElement, ProjectNode } from './types'

/** What a page says of itself in search results, in shared links and in the browser's tab. */
export interface PageAbout {
  /** What the design calls it, over any title that its own code has. */
  title?: string
  /** Its title when neither the design nor its code gives one. */
  fallbackTitle?: string
  description?: string
  /** The picture that goes with a link to it, by its path from the root of the site. */
  image?: { path: string; width: number; height: number }
}

/** What all the pages of a site say of it. */
export interface SiteAbout {
  name?: string
  /** Where the site is, without a slash at the end, when the pages have to say it. */
  origin?: string
  language?: string
  /** The icon of the browser's tab and the one of a phone's home screen, by path. */
  icon?: { tab: string; touch: string }
}

/** The `<meta>` that an element is, whichever way it goes by its name. */
const metaName = ({ tag, attributes }: ProjectElement) =>
  tag === 'meta'
    ? (plainValue(attributes.property) ?? plainValue(attributes.name))?.toLowerCase()
    : undefined

/** What says the same thing of a page, so that it says it once. */
function subjectOf(node: ProjectNode): string | undefined {
  if (node.type !== 'element') return undefined
  if (node.tag === 'title') return 'title'
  const meta = metaName(node)
  if (node.tag !== 'link') return meta
  const rel = plainValue(node.attributes.rel)?.toLowerCase()
  return rel === 'shortcut icon' ? 'icon' : rel
}

const element = (
  tag: string,
  attributes: Record<string, string>,
  children: ProjectNode[] = []
): ProjectElement => ({ type: 'element', tag, attributes, children })

const contentOf = ({ head }: PageNodes, subject: string): string | undefined => {
  const node = head.find((candidate) => subjectOf(candidate) === subject)
  if (node?.type !== 'element') return undefined
  const text = node.children.at(0)
  const words = text?.type === 'text' ? text.text : plainValue(node.attributes.content)
  return words?.trim() || undefined
}

/** What the code of a page already says of it. */
export function readPageAbout(html: string): Pick<PageAbout, 'title' | 'description'> {
  const page = readPage(html)
  return { title: contentOf(page, 'title'), description: contentOf(page, 'description') }
}

/** The whole address of a page. */
const addressOf = (origin: string, route: string) => origin + encodeURI(route)

/** An element that goes in a head, and whether the design asked for it rather than its code. */
type Said = [node: ProjectElement, isDesigned: boolean]

function cardOf(about: PageAbout, site: SiteAbout, page: PageNodes, address?: string): Said[] {
  const { image } = about
  const title = about.title ?? contentOf(page, 'title') ?? about.fallbackTitle
  const description = about.description ?? contentOf(page, 'description')
  const property = (name: string, content: string | undefined, isDesigned: boolean): Said[] =>
    content ? [[element('meta', { property: `og:${name}`, content }), isDesigned]] : []
  // A link that nothing is said of is shared as each network sees fit.
  if (!about.title && !description && !image && !site.name) return []
  return [
    ...property('type', 'website', false),
    ...property('title', title, !!about.title),
    ...property('description', description, !!about.description),
    ...property('site_name', site.name, true),
    ...property('url', address, true),
    ...(image
      ? [
          // Networks want a whole address.
          ...property('image', `${site.origin ?? ''}/${image.path}`, true),
          ...property('image:width', String(image.width), true),
          ...property('image:height', String(image.height), true)
        ]
      : [])
  ]
}

/**
 * Has a page say what its design tells of it and of its site. What its own code already says
 * stays, except where the design says otherwise.
 */
export function introduce(page: PageNodes, about: PageAbout, site: SiteAbout, route: string): void {
  const { description, image } = about
  const title = about.title ?? about.fallbackTitle
  const address = site.origin && addressOf(site.origin, route)
  const meta = (name: string, content: string) => element('meta', { name, content })
  const link = (rel: string, href: string) => element('link', { rel, href })
  const said: (Said | false | null | undefined | '')[] = [
    title && [element('title', {}, [{ type: 'text', text: title }]), !!about.title],
    description && [meta('description', description), true],
    address && [link('canonical', address), true],
    ...cardOf(about, site, page, address),
    image && [meta('twitter:card', 'summary_large_image'), true],
    site.icon && [link('icon', `/${site.icon.tab}`), true],
    site.icon && [link('apple-touch-icon', `/${site.icon.touch}`), true]
  ]
  const own = new Set(page.head.map(subjectOf))
  const added = compact(said)
    .filter(([node, isDesigned]) => isDesigned || !own.has(subjectOf(node)))
    .map(([node]) => node)
  const taken = new Set(added.map(subjectOf))
  page.head = [...page.head.filter((node) => !taken.has(subjectOf(node) ?? '')), ...added]
  if (site.language) page.html = { lang: site.language, ...page.html }
}

/** The files that tell search engines which pages the site has, once its address is known. */
export function searchFiles(
  origin: string | undefined,
  routes: readonly string[]
): ExportHTMLFile[] {
  if (!origin) return []
  const urls = routes.map((route) => {
    return `  <url><loc>${addressOf(origin, route).replaceAll('&', '&amp;')}</loc></url>`
  })
  const sitemap = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...urls,
    '</urlset>',
    ''
  ]
  return [
    { path: 'sitemap.xml', content: sitemap.join('\n') },
    { path: 'robots.txt', content: `User-agent: *\nAllow: /\n\nSitemap: ${origin}/sitemap.xml\n` }
  ]
}
