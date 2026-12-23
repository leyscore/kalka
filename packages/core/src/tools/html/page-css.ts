import type { PageRules } from '@kalka/dom-css/import'
import { writtenRootCSS, type CSSDeclarations, type SceneGraph } from '@kalka/scene-graph'

/**
 * What written HTML's style sheets say of the page around it: its custom properties, which the
 * layers' own CSS reads, and what its `body` paints and lays out.
 */

/** The text of the `<style>` elements of written HTML. */
export function styleSheets(html: string): string {
  return [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)].map((match) => match[1]).join('\n')
}

/** A rule for the custom properties, or nothing without any. */
export function rootRule(variables: CSSDeclarations): string {
  const body = Object.entries(variables)
    .map(([name, value]) => `${name}: ${value}`)
    .join('; ')
  return body ? `:root { ${body} }` : ''
}

/** Declarations as the text of a double-quoted `style` attribute. */
export function inlineCSS(declarations: CSSDeclarations): string {
  return Object.entries(declarations)
    .map(([name, value]) => `${name}:${value};`)
    .join('')
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
}

/**
 * Several elements written onto a page follow one another, as in a browser's body and in the
 * preview drawn while they stream, so they become one frame laid out like that body.
 */
export function asOnePage(html: string, { variables, body }: PageRules, width: number): string {
  const style = inlineCSS({ width: `${width}px`, ...variables, ...body })
  return `<div style="${style}">${html}</div>`
}

/** The custom properties a layer's CSS can read: its own, then those of the layers around it. */
export function variablesInScope(graph: SceneGraph, id: string): CSSDeclarations {
  const node = graph.getNode(id)
  if (!node) return {}
  const own = Object.fromEntries(
    Object.entries(node.style).filter(([property]) => property.startsWith('--'))
  )
  return node.parentId ? { ...variablesInScope(graph, node.parentId), ...own } : own
}

/**
 * The page the HTML is measured in keeps no box of its own: the frame written for the page holds
 * what its `body` paints and lays out, or nothing does. What text inherits from it stays.
 */
const BARE_BOX_CSS =
  'html,body{display:block!important;width:auto!important;max-width:none!important;height:auto!important;min-height:0!important;margin:0!important;padding:0!important;border:0!important}'

/** The same for a page whose code is kept, read in a `<div>` as the canvas shows it in its body. */
export const KEPT_PAGE_CSS = `${BARE_BOX_CSS}${writtenRootCSS('body>div')}`

/** The same for a page whose code is not kept: nothing would hold the root's font size for it. */
export const BARE_PAGE_CSS = `${BARE_BOX_CSS}html{font-size:16px!important}`

/** The background a page's `body` paints, its variables read; none when it paints none. */
export function pageBackground({ variables, body }: PageRules): string | undefined {
  const names = ['background', 'background-color'].filter((name) => name in body)
  if (names.length === 0) return undefined
  return body[names[0]].replaceAll(/var\(\s*(--[\w-]+)\s*\)/g, (reference, name: string) =>
    name in variables ? variables[name] : reference
  )
}
