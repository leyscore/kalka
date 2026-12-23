/**
 * A page as someone whose system is light, or dark, sees it. What shows a page is part of the
 * app, whose own theme is not the page's to follow.
 */

export type ColorScheme = 'light' | 'dark'

const ASKED = /\(\s*prefers-color-scheme\s*:\s*(light|dark)\s*\)/gi
const EITHER = /(color-scheme\s*:\s*(?:only\s+)?)(?:light\s+dark|dark\s+light)\b/gi
const YES = '(min-width: 0px)'
const NO = '(max-width: 0px)'

/** A style sheet, or a media query, with what it asks of the system's colors answered. */
export function colorSchemeCSS(css: string, scheme: ColorScheme): string {
  if (!css.includes('color-scheme')) return css
  return css
    .replace(ASKED, (_asked, wanted: string) => (wanted.toLowerCase() === scheme ? YES : NO))
    .replace(EITHER, (_either, property: string) => `${property}${scheme}`)
}

/** Answers it in the elements of a page that is not shown yet. */
export function answerColorScheme(page: ParentNode, scheme: ColorScheme): void {
  for (const name of ['media', 'style'])
    for (const element of page.querySelectorAll(`[${name}*="color-scheme"]`))
      element.setAttribute(name, colorSchemeCSS(element.getAttribute(name) ?? '', scheme))
}
