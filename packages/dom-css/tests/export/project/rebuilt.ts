import { siteProject, type SitePageSource, type SiteProject } from '#dom-css/export'
import type { ProjectNode, ProjectValue } from '#dom-css/export/project/types'

import { SceneGraph } from '@kalka/scene-graph'

/** What a use gives the component being drawn. */
interface Given {
  props: Record<string, string | null>
  content: Record<string, ProjectNode[]>
  /** What the content was given in. */
  outside?: Given
}

function said(value: ProjectValue, { props }: Given): string | null {
  if (typeof value === 'string') return value
  if ('prop' in value) return props[value.prop] ?? null
  return value.values.get(props[value.by] ?? '') ?? null
}

function drawn({ components }: SiteProject, nodes: readonly ProjectNode[], given: Given): string {
  const draw = (node: ProjectNode, around: Given): string => {
    const all = (inner: readonly ProjectNode[], of: Given) =>
      inner.map((child) => draw(child, of)).join('')
    switch (node.type) {
      case 'text':
        return node.text
      case 'comment':
        return `<!--${node.text}-->`
      case 'words':
        return around.props[node.prop] ?? ''
      case 'content':
        return all(around.content[node.prop] ?? [], around.outside ?? around)
      case 'use': {
        const component = components.find(({ name }) => name === node.component)
        if (!component) throw new Error(`No component ${node.component}`)
        const props = Object.entries(node.props).map(([name, value]) => [name, said(value, around)])
        return all(component.tree, {
          props: Object.fromEntries(props),
          content: node.content,
          outside: around
        })
      }
      default: {
        const attributes = Object.entries(node.attributes).flatMap(([name, value]) => {
          const words = said(value, around)
          return words === null ? [] : ` ${name}="${words}"`
        })
        return `<${node.tag}${attributes.join('')}>${all(node.children, around)}</${node.tag}>`
      }
    }
  }
  return nodes.map((node) => draw(node, given)).join('')
}

/** The body of a page, every component and the layout drawn out again. */
export function rebuilt(site: SiteProject, slug: string): string {
  const page = site.pages.find((candidate) => candidate.slug === slug)
  if (!page) throw new Error(`No page ${slug}`)
  return drawn(site, site.layout.tree, {
    props: { page: slug },
    content: { children: page.body }
  }).trim()
}

/** A site of these bodies by slug, the first one its home. */
export function siteOf(
  bodies: Record<string, string>,
  { css = '', graph = new SceneGraph() }: { css?: string; graph?: SceneGraph } = {}
): Promise<SiteProject> {
  const pages = Object.entries(bodies).map(([slug, body], at): SitePageSource => ({
    name: slug,
    slug,
    route: at === 0 ? '/' : `/${slug}`,
    base: '',
    html: `<!doctype html><html lang="en"><head><style>${css}</style></head><body>${body}</body></html>`
  }))
  return siteProject({ name: 'test', graph, pages, fonts: [], links: new Map() })
}
