// What a pseudo-element draws when its `content` is more than a quoted string: numbers a page
// counts with CSS counters (line numbers in a code block, steps in a list), and attribute values.
// The browser hands out the `content` as written, `counter(line)`, never the number it drew, so
// the counters are counted again here the way CSS counts them: in document order, each element
// and pseudo-element resetting, setting, then incrementing them.
import { drawnChildren } from './drawn-children'

/** The parts of a `content` value a pseudo-element's text is made of. */
type ContentPart =
  | { kind: 'text'; text: string }
  | { kind: 'counter'; name: string; style: string }
  | { kind: 'counters'; name: string; separator: string; style: string }
  | { kind: 'attr'; name: string }

/** Reads a counter for one pseudo-element: its instances, outermost first. */
export type CounterReader = (name: string) => readonly number[]

function unquote(token: string): string {
  return token.slice(1, -1).replace(/\\(["'\\])/g, '$1')
}

/** Splits a function's arguments, keeping commas inside quoted strings. */
function functionArguments(inside: string): string[] {
  return (inside.match(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[^,]+/g) ?? []).map((part) =>
    part.trim()
  )
}

/** The parts of a computed `content` value, or null when it draws nothing. */
export function contentParts(content: string): ContentPart[] | null {
  if (!content || content === 'none' || content === 'normal') return null
  const parts: ContentPart[] = []
  const tokens =
    /"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|([a-z-]+)\(((?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[^)])*)\)|\S+/gi
  for (const match of content.matchAll(tokens)) {
    const token = match[0]
    if (token.startsWith('"') || token.startsWith("'")) {
      parts.push({ kind: 'text', text: unquote(token) })
      continue
    }
    const fn = match[1]?.toLowerCase()
    const args = functionArguments(match[2] ?? '')
    const name = args[0] ?? ''
    if (fn === 'counter') parts.push({ kind: 'counter', name, style: args[1] ?? 'decimal' })
    else if (fn === 'counters')
      parts.push({
        kind: 'counters',
        name,
        separator: unquote(args[1] ?? '""'),
        style: args[2] ?? 'decimal'
      })
    else if (fn === 'attr') parts.push({ kind: 'attr', name })
    // Anything else (quotes, images, `/ alt text`) draws no text of its own here.
  }
  return parts
}

/** Whether a `content` value counts, so the page's counters have to be read for it. */
export function countsWithCounters(content: string): boolean {
  return /\bcounters?\(/i.test(content)
}

const ROMAN: readonly (readonly [number, string])[] = [
  [1000, 'm'],
  [900, 'cm'],
  [500, 'd'],
  [400, 'cd'],
  [100, 'c'],
  [90, 'xc'],
  [50, 'l'],
  [40, 'xl'],
  [10, 'x'],
  [9, 'ix'],
  [5, 'v'],
  [4, 'iv'],
  [1, 'i']
]

function roman(value: number): string {
  if (value <= 0 || value >= 4000) return String(value)
  let rest = value
  let out = ''
  for (const [amount, letters] of ROMAN) {
    while (rest >= amount) {
      out += letters
      rest -= amount
    }
  }
  return out
}

function alphabetic(value: number): string {
  if (value <= 0) return String(value)
  let rest = value
  let out = ''
  while (rest > 0) {
    rest--
    out = String.fromCodePoint(97 + (rest % 26)) + out
    rest = Math.floor(rest / 26)
  }
  return out
}

/** A counter's value as a counter style writes it; unknown styles write it in decimal. */
export function formatCounter(value: number, style: string): string {
  switch (style) {
    case 'none':
      return ''
    case 'disc':
      return '•'
    case 'circle':
      return '◦'
    case 'square':
      return '▪'
    case 'decimal-leading-zero':
      return value >= 0 && value < 10 ? `0${value}` : String(value)
    case 'lower-roman':
      return roman(value)
    case 'upper-roman':
      return roman(value).toUpperCase()
    case 'lower-alpha':
    case 'lower-latin':
      return alphabetic(value)
    case 'upper-alpha':
    case 'upper-latin':
      return alphabetic(value).toUpperCase()
    default:
      return String(value)
  }
}

/**
 * The text a pseudo-element draws: its strings, its counters as the page counts them, and its
 * attribute values; null when it draws nothing. Without `counters`, a counter writes nothing.
 */
export function contentText(
  content: string,
  element: Element | null = null,
  counters: CounterReader | null = null
): string | null {
  const parts = contentParts(content)
  if (!parts) return null
  return parts
    .map((part) => {
      if (part.kind === 'text') return part.text
      if (part.kind === 'attr') return element?.getAttribute(part.name) ?? ''
      const values = counters?.(part.name) ?? []
      if (part.kind === 'counter') {
        const value = values.at(-1)
        return value === undefined ? '' : formatCounter(value, part.style)
      }
      return values.map((value) => formatCounter(value, part.style)).join(part.separator)
    })
    .join('')
}

/** `counter-reset: a 1 b` as name and value pairs, each name taking `fallback` when it has none. */
export function counterList(value: string, fallback: number): [string, number][] {
  if (!value || value === 'none') return []
  const pairs: [string, number][] = []
  for (const token of value.trim().split(/\s+/)) {
    const number = Number(token)
    const last = pairs.at(-1)
    if (Number.isInteger(number) && last) last[1] = number
    else pairs.push([token, fallback])
  }
  return pairs
}

interface Instance {
  /** The element whose children the counter reaches: the parent of the one that reset it. */
  owner: Element
  value: number
}

type Which = '::before' | '::after'

/**
 * Counts every CSS counter of a document in document order and answers, for each pseudo-element
 * whose `content` counts, the counter values it draws.
 */
export function countDocument(root: Element): (element: Element, which: Which) => CounterReader {
  const scopes = new Map<string, Instance[]>()
  const seen = new Map<Element, Partial<Record<Which, Map<string, number[]>>>>()

  const instances = (name: string) => {
    let list = scopes.get(name)
    if (!list) {
      list = []
      scopes.set(name, list)
    }
    return list
  }

  const apply = (style: CSSStyleDeclaration, owner: Element, listItem: boolean) => {
    for (const [name, value] of counterList(style.getPropertyValue('counter-reset'), 0)) {
      const list = instances(name)
      const top = list.at(-1)
      if (top?.owner === owner) top.value = value
      else list.push({ owner, value })
    }
    for (const [name, value] of counterList(style.getPropertyValue('counter-set'), 0)) {
      const top = instances(name).at(-1)
      if (top) top.value = value
      else instances(name).push({ owner, value })
    }
    const increments = counterList(style.getPropertyValue('counter-increment'), 1)
    if (listItem && !increments.some(([name]) => name === 'list-item'))
      increments.push(['list-item', 1])
    for (const [name, value] of increments) {
      const top = instances(name).at(-1)
      if (top) top.value += value
      else instances(name).push({ owner, value })
    }
  }

  const record = (element: Element, which: Which, content: string) => {
    const names = (contentParts(content) ?? []).flatMap((part) =>
      part.kind === 'counter' || part.kind === 'counters' ? [part.name] : []
    )
    if (names.length === 0) return
    const values = new Map(
      names.map((name) => [name, (scopes.get(name) ?? []).map((instance) => instance.value)])
    )
    seen.set(element, { ...seen.get(element), [which]: values })
  }

  const visitPseudo = (element: Element, which: Which) => {
    const style = getComputedStyle(element, which)
    const content = style.getPropertyValue('content')
    if (!content || content === 'none' || content === 'normal') return
    apply(style, element, false)
    record(element, which, content)
  }

  const visit = (element: Element) => {
    const style = getComputedStyle(element)
    if (style.display === 'none') return
    const owner = element.parentElement ?? element
    apply(style, owner, style.display === 'list-item')
    visitPseudo(element, '::before')
    for (const child of drawnChildren(element)) if (child instanceof Element) visit(child)
    visitPseudo(element, '::after')
    // The counters its children reset end with it.
    for (const list of scopes.values()) {
      while (list.at(-1)?.owner === element) list.pop()
    }
  }

  visit(root)
  return (element, which) => (name) => seen.get(element)?.[which]?.get(name) ?? []
}
