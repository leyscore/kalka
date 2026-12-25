import { everyNode, plainValue } from './nodes'
import type { ProjectElement, ProjectNode } from './types'

/** Where each page is, by the ways other pages may call it. */
export class Routes {
  readonly #routes = new Map<string, string>()

  constructor(pages: readonly { name: string; slug: string; route: string }[]) {
    for (const { slug, route } of pages) this.#routes.set(slug, route)
    for (const { name, route } of pages) {
      const called = name.trim().toLowerCase().replaceAll(/\s+/g, '-')
      if (!this.#routes.has(called)) this.#routes.set(called, route)
    }
  }

  /** The address of a link to one of the pages, such as `pricing.html#plans`, as the site has it. */
  resolve(href: string): string | undefined {
    const [, path = '', rest = ''] = /^([^?#]*)(.*)$/s.exec(href) ?? []
    if (path === '/' || path === './') return `/${rest}`
    if (!path || /^[a-z][\w+.-]*:|^\/\//i.test(path)) return undefined
    const called = path
      .replace(/^(?:\.?\/)+/, '')
      .replace(/\/$/, '')
      .replace(/\.html?$/i, '')
      .toLowerCase()
    const route = this.#routes.get(called)
    return route && route + rest
  }
}

const LINKING: Partial<Record<string, string>> = { a: 'href', area: 'href', form: 'action' }

const LEADS_NOWHERE = /^(?:#|javascript:.*)?$/i

/** Has a click on the element open `address`, unless it leads somewhere already. */
function lead(element: ProjectElement, address: string): void {
  const { attributes, tag } = element
  if (tag === 'a' && LEADS_NOWHERE.test(plainValue(attributes.href) ?? ''))
    attributes.href = address
  if (tag === 'button' && !('onclick' in attributes))
    attributes.onclick = `location.href = ${JSON.stringify(address)}`
}

/** Points the links between pages at where these are, and the layers that lead somewhere there. */
export function linkPages(
  content: readonly ProjectNode[],
  routes: Routes,
  addresses: ReadonlyMap<string, string>
): void {
  const visit = (nodes: readonly ProjectNode[], around: ProjectElement | null): void => {
    for (const node of nodes) {
      if (node.type !== 'element') continue
      const isClicked = node.tag === 'a' || node.tag === 'button'
      const clicked = isClicked ? node : around
      const address = node.layer && addresses.get(node.layer)
      if (address && clicked) lead(clicked, address)
      visit(node.children, clicked)
    }
  }
  visit(content, null)
  for (const node of everyNode(content)) {
    const name = node.type === 'element' ? LINKING[node.tag] : undefined
    if (node.type !== 'element' || !name) continue
    const address = routes.resolve(plainValue(node.attributes[name]) ?? '')
    if (address) node.attributes[name] = address
  }
}
