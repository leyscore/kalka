import type { PageRules } from '@kalka/dom-css/import'

/** What written HTML's style sheets say of the page around it, such as what its `body` paints. */

/** The text of the `<style>` elements of written HTML. */
export function styleSheets(html: string): string {
  return [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)].map((match) => match[1]).join('\n')
}

/**
 * The page the HTML is measured in keeps no box of its own: the frame written for the page holds
 * what its `body` paints and lays out, or nothing does. What text inherits from it stays.
 */
export const BARE_PAGE_CSS =
  'html,body{display:block!important;width:auto!important;max-width:none!important;height:auto!important;min-height:0!important;margin:0!important;padding:0!important;border:0!important}html{font-size:16px!important}'

/** The background a page's `body` paints, its variables read; none when it paints none. */
export function pageBackground({ variables, body }: PageRules): string | undefined {
  const names = ['background', 'background-color'].filter((name) => name in body)
  if (names.length === 0) return undefined
  return body[names[0]].replaceAll(/var\(\s*(--[\w-]+)\s*\)/g, (reference, name: string) =>
    name in variables ? variables[name] : reference
  )
}
