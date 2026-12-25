import { plainValue, isBlank, type PageNodes } from './nodes'
import type { ProjectElement, ProjectNode } from './types'

/** What can hold braces and semicolons that end nothing, and then those that do. */
const TOKEN =
  /url\(\s*[^"'\s)][^)]*\)|\/\*[\s\S]*?(?:\*\/|$)|"(?:\\[\s\S]|[^"\\])*(?:"|$)|'(?:\\[\s\S]|[^'\\])*(?:'|$)|[{};]/g

/** A stylesheet as its outermost rules, each with the comments before it. */
export function outerRules(css: string): string[] {
  const rules: string[] = []
  let depth = 0
  let start = 0
  for (const { 0: token, index } of css.matchAll(TOKEN)) {
    if (token === '{') depth++
    if (token === '}') depth = Math.max(0, depth - 1)
    if (depth > 0 || (token !== '}' && token !== ';')) continue
    rules.push(css.slice(start, index + 1).trim())
    start = index + 1
  }
  const rest = css.slice(start).trim()
  return rest ? [...rules, rest] : rules
}

function sheetOf(node: ProjectNode): string | undefined {
  if (node.type !== 'element' || node.tag !== 'style') return undefined
  const { type = 'text/css', media } = node.attributes
  if (!/^(?:text\/css)?$/i.test(plainValue(type) ?? '')) return undefined
  const css = node.children.map((child) => (child.type === 'text' ? child.text : '')).join('')
  const about = plainValue(media)
  return about ? `@media ${about}{${css}}` : css
}

/** The nodes without the style elements that `taken` has, or the line each was on. */
function without(nodes: readonly ProjectNode[], taken: ReadonlySet<ProjectNode>): ProjectNode[] {
  return nodes.filter(
    (node, at) => !taken.has(node) && !(at > 0 && taken.has(nodes[at - 1]) && isBlank(node))
  )
}

/** Whether something in the page styles it from further in, which has to stay the last to. */
const holdsStyle = ({ children }: ProjectElement): boolean =>
  children.some((child) => child.type === 'element' && (child.tag === 'style' || holdsStyle(child)))

/**
 * Takes the stylesheets out of a page, in the order they apply. One inside an element of the
 * page stays there, as does any after it, which wins over it.
 */
export function takeSheets(page: PageNodes): { page: PageNodes; css: string } {
  const taken = new Set<ProjectNode>()
  const sheets: string[] = []
  for (const node of [...page.head, ...page.content]) {
    if (node.type === 'element' && node.tag !== 'style' && holdsStyle(node)) break
    const css = sheetOf(node)
    if (css === undefined) continue
    taken.add(node)
    sheets.push(css.trim())
  }
  const { head, content } = page
  return {
    page: { ...page, head: without(head, taken), content: without(content, taken) },
    css: sheets.join('\n')
  }
}

/**
 * The rules that every page starts with, and what each has after them. Rules shared further on
 * stay with their pages: moved ahead of the ones before them, they would no longer win.
 */
export function shareSheets(sheets: readonly string[]): { shared: string; own: string[] } {
  if (sheets.length < 2) return { shared: sheets.at(0) ?? '', own: sheets.map(() => '') }
  const pages = sheets.map(outerRules)
  const [first, ...others] = pages
  const differs = first.findIndex((rule, at) => others.some((rules) => rules[at] !== rule))
  const shared = differs === -1 ? first.length : differs
  const written = (rules: string[]) => rules.join('\n')
  return {
    shared: written(first.slice(0, shared)),
    own: pages.map((rules) => written(rules.slice(shared)))
  }
}
