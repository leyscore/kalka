import { isBlank } from '../nodes'
import type { ProjectNode, SiteProject } from '../types'
import type { Components } from './runs'

/** How many wrappers around a whole page are looked into. */
const MOST_WRAPPERS = 4

/** What a page has around its own content. */
interface Framed {
  tree: ProjectNode[]
  content: ProjectNode[]
}

/** The element that a node is, or the one that its component draws. */
export function rootOf(node: ProjectNode, components: Components): ProjectNode {
  if (node.type !== 'use') return node
  return components.get(node.component)?.tree.at(0) ?? node
}

function framed(list: ProjectNode[], components: Components, wrappers = 0): Framed | null {
  const tags = list.map((node) => {
    const root = rootOf(node, components)
    return root.type === 'element' ? root.tag : ''
  })
  const [header, footer, main] = [
    tags.indexOf('header'),
    tags.lastIndexOf('footer'),
    tags.indexOf('main')
  ]
  let [start, end] = [0, list.length]
  if (main !== -1 && main === tags.lastIndexOf('main')) [start, end] = [main, main + 1]
  else {
    // A header after a section is that of what follows, and not of the page.
    if (header !== -1 && !tags.slice(0, header).includes('section')) start = header + 1
    if (footer >= start && !tags.slice(footer).includes('section')) end = footer
  }
  if (header !== -1 || footer !== -1) {
    if (start === 0 && end === list.length) return null
    const place: ProjectNode = { type: 'content', prop: 'children' }
    return {
      tree: [...list.slice(0, start), place, ...list.slice(end)],
      content: list.slice(start, end)
    }
  }
  const only = list.find((node) => !isBlank(node))
  if (wrappers === MOST_WRAPPERS || only?.type !== 'element') return null
  if (list.some((node) => node !== only && !isBlank(node))) return null
  const inside = framed(only.children, components, wrappers + 1)
  return inside && { ...inside, tree: [{ ...only, children: inside.tree }] }
}

/**
 * A site of one page with its header and footer in the layout, as those of several pages are: the
 * products and the cart of a store have them too.
 */
export function withStoreFrame(site: SiteProject): SiteProject {
  const [page, ...others] = site.pages
  const [place] = site.layout.tree
  if (others.length > 0 || site.layout.tree.length !== 1 || place.type !== 'content') return site
  const components = new Map(site.components.map((component) => [component.name, component]))
  const frame = framed(page.body, components)
  if (!frame) return site
  return {
    ...site,
    layout: { ...site.layout, tree: frame.tree },
    pages: [{ ...page, body: frame.content }]
  }
}
