import type {
  HTMLEditRefusal,
  HTMLElementNode,
  HTMLRule,
  HTMLSource,
  HTMLState,
  NewHTMLState
} from '@kalka/engine'

export type { HTMLEditRefusal, HTMLElementNode, HTMLRule, HTMLSource, HTMLState, NewHTMLState }

import type { SceneGraph } from './index'
import type { SceneNode } from './types'
import { writtenArtboard, writtenSource, type WrittenHTML } from './written'

/** When a rule of a page styles an element, or which of its pseudo-elements. */
export type StateCase = Pick<HTMLState, 'media' | 'states' | 'pseudo'>

/**
 * How an element looks in one case: under the pointer, in a narrow window, in its `::before`, or
 * several of these at once. The rules of the page's code for that case are read as one.
 */
export interface ElementState extends StateCase {
  /** The same as long as the case is, whatever is written for it. */
  key: string
  /** What it sets, each property with the value that wins. */
  values: { name: string; value: string }[]
  /** How many other elements of the page its rules style too. */
  others: number
}

/** An element of a page kept as it was written, which a layer stands for. */
export interface PageElement {
  artboard: SceneNode & { written: WrittenHTML }
  element: number
  /** The layer that stands for it: the one asked about, or the one it is in. */
  layer: SceneNode
}

/** What was read of a page's code, kept as long as the code is. */
interface PageReading {
  kinds: Map<number, string>
  body: number | undefined
  /** Whether the text says an element, which a browser may have added instead. */
  said: Map<number, boolean>
  states: Map<number, ElementState[]>
}

const readings = new WeakMap<WrittenHTML, PageReading>()

function readingOf(written: WrittenHTML): PageReading | undefined {
  let reading = readings.get(written)
  const outline = reading ? undefined : writtenSource(written)?.outline()
  if (outline) {
    reading = {
      kinds: new Map(outline.map(({ id, kind }) => [id, kind])),
      body: outline.find(({ kind }) => kind === 'body')?.id,
      said: new Map(),
      states: new Map()
    }
    readings.set(written, reading)
  }
  return reading
}

function isSaid(written: WrittenHTML, { said }: PageReading, element: number): boolean {
  let known = said.get(element)
  if (known === undefined) {
    try {
      known = writtenSource(written)?.marked(element, 'data-mark') !== undefined
    } catch {
      known = false
    }
    said.set(element, known)
  }
  return known
}

function hasCode(artboard: SceneNode | null): artboard is PageElement['artboard'] {
  return artboard?.written != null
}

/**
 * The element whose states a layer shows. A run of text and what a `::before` draws have none of
 * their own: theirs are those of the element they are in.
 */
export function pageElement(graph: SceneGraph, node: SceneNode): PageElement | null {
  const artboard = writtenArtboard(graph, node)
  const reading = hasCode(artboard) && readingOf(artboard.written)
  if (!reading) return null
  let layer: SceneNode | undefined = node
  while (layer) {
    const whole = layer.id === artboard.id && layer.writtenElement === null
    const element = whole ? reading.body : (layer.writtenElement ?? undefined)
    const kind = element === undefined ? undefined : reading.kinds.get(element)
    if (element !== undefined && (kind === 'element' || kind === 'body'))
      return isSaid(artboard.written, reading, element) ? { artboard, element, layer } : null
    if (layer.id === artboard.id || !layer.parentId) return null
    layer = graph.getNode(layer.parentId)
  }
  return null
}

/** Names a case, so that a state is found again in code that was changed since. */
export function stateKey({ media, states, pseudo }: StateCase): string {
  return JSON.stringify([
    media.map(({ text }) => text.replaceAll(/\s+/g, '')),
    states.map(({ name, element }) => `${name} ${element}`).sort(),
    pseudo
  ])
}

/** The rules for one case that say something, in the order they are written. */
function rulesFor(source: HTMLSource, element: number, key: string): HTMLState[] {
  return source
    .states(element)
    .filter((rule) => rule.declarations.length > 0 && stateKey(rule) === key)
    .sort((a, b) => a.rule - b.rule)
}

function readStates(rules: readonly HTMLState[]): ElementState[] {
  const states = new Map<string, ElementState & { important: Set<string> }>()
  for (const said of rules) {
    if (said.declarations.length === 0) continue
    const key = stateKey(said)
    let state = states.get(key)
    if (!state) {
      const { media, states: when, pseudo } = said
      state = { key, media, states: when, pseudo, values: [], others: 0, important: new Set() }
      states.set(key, state)
    }
    state.others = Math.max(state.others, said.reach - 1)
    for (const { name, value, important } of said.declarations) {
      if (state.important.has(name) && !important) continue
      if (important) state.important.add(name)
      const known = state.values.find((other) => other.name === name)
      if (known) known.value = value
      else state.values.push({ name, value })
    }
  }
  return [...states.values()].map(({ important: _important, ...state }) => state)
}

/** What the page's rules say of an element other than at rest, in the order they win. */
export function elementStates({ artboard, element }: PageElement): readonly ElementState[] {
  const { written } = artboard
  const reading = readingOf(written)
  if (!reading) return []
  let found = reading.states.get(element)
  if (!found) {
    found = readStates(writtenSource(written)?.states(element) ?? [])
    reading.states.set(element, found)
  }
  return found
}

/** Whether a case may be how a page looks at rest in a window this wide. */
export function mayShowAtRest({ media, states }: StateCase, width: number): boolean {
  return (
    states.length === 0 &&
    media.every(({ min, max }) => (min ?? 0) <= width && width <= (max ?? Infinity))
  )
}

/**
 * Sets a property an element has in one of its states, or takes it away for null, and with its
 * last property the state.
 */
export function setStateValue(
  source: HTMLSource,
  element: number,
  key: string,
  name: string,
  value: string | null
): HTMLEditRefusal | undefined {
  const rules = rulesFor(source, element, key)
  const saying = rules.filter(({ declarations }) => declarations.some((said) => said.name === name))
  if (value !== null) {
    const important = saying.filter(({ declarations }) =>
      declarations.some((said) => said.name === name && said.important)
    )
    const rule = (important.at(-1) ?? saying.at(-1) ?? rules.at(-1))?.rule
    if (rule === undefined) return 'not-found'
    return source.edit({ op: 'state', id: element, rule, name, value })
  }
  // From the last on, so that what is taken away moves none of those still to change.
  for (const { rule, part, declarations } of saying.reverse()) {
    const refusal = declarations.every((said) => said.name === name)
      ? source.edit({ op: 'remove-rule', id: rule, part })
      : source.edit({ op: 'state', id: element, rule, name, value })
    if (refusal) return refusal
  }
  return undefined
}

/** Takes away all that is said of an element in one of its states. */
export function removeState(
  source: HTMLSource,
  element: number,
  key: string
): HTMLEditRefusal | undefined {
  for (const { rule, part } of rulesFor(source, element, key).reverse()) {
    const refusal = source.edit({ op: 'remove-rule', id: rule, part })
    if (refusal) return refusal
  }
  return undefined
}

/** The case a new rule for an element is for. */
export function newStateCase(
  element: number,
  { state, pseudo, media }: NewHTMLState,
  widths: Pick<PageWidths, 'min' | 'max'> = { min: null, max: null }
): StateCase {
  return {
    media: media === undefined ? [] : [{ text: `@media ${media}`, ...widths }],
    states: state === undefined ? [] : [{ name: state, element }],
    pseudo: pseudo ?? null
  }
}

/** Window widths a page has rules for. */
export interface PageWidths {
  /** What follows `@media`. */
  query: string
  min: number | null
  max: number | null
}

const widthsOf = new WeakMap<WrittenHTML, PageWidths[]>()

/** The window widths a page has rules for, each once, in the order they are written. */
export function pageWidths(written: WrittenHTML): PageWidths[] {
  const known = widthsOf.get(written)
  if (known) return known
  const widths = new Map<string, PageWidths>()
  for (const { selector, min = null, max = null } of writtenSource(written)?.rules() ?? []) {
    if (min === null && max === null) continue
    const query = selector.slice('@media'.length).trim()
    const key = query.replaceAll(/\s+/g, '')
    if (!widths.has(key)) widths.set(key, { query, min, max })
  }
  const found = [...widths.values()]
  widthsOf.set(written, found)
  return found
}

/** Whether some rule for the window's width applies in a window of one width and not the other. */
export function changesBetween(written: WrittenHTML, from: number, to: number): boolean {
  const applies = (media: PageWidths, width: number) =>
    mayShowAtRest({ media: [{ text: '', ...media }], states: [], pseudo: null }, width)
  return pageWidths(written).some((media) => applies(media, from) !== applies(media, to))
}
