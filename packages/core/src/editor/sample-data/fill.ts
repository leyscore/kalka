import { compact } from 'es-toolkit'

import type { SceneGraph, SceneNode } from '@kalka/scene-graph'

import { classifySampleText, itemTextRole, type SampleKind } from './classify'
import {
  ARTICLE_TITLES,
  CITIES,
  COMPANIES,
  DESCRIPTIONS,
  EMAIL_DOMAINS,
  FIRST_NAMES,
  ITEM_TITLES,
  JOB_TITLES,
  LAST_NAMES,
  LONG_NAMES,
  PRODUCT_NAMES,
  REVIEWS,
  SHORT_NAMES,
  STATUSES,
  STOP_WORDS,
  type SampleLanguage
} from './pools'

/**
 * What examples go in:
 * - `realistic`: believable names, prices, reviews and dates;
 * - `hard`: the cases layouts break on, very long and very short text, zero and 999+;
 * - `empty`: lists with no item left and counts at zero;
 * - `loaded`: a busy account, with large counts and full lists.
 */
export type SampleScenario = 'realistic' | 'hard' | 'empty' | 'loaded'

export interface SampleFillOptions {
  scenario?: SampleScenario
  /** Same seed, same examples; a new one each time gives new examples. */
  seed?: number
  /** The app's language, for dates and times and when the design's own language is unclear. */
  locale?: string
  /** Dates are spread over the weeks before it. */
  now?: Date
}

/** What filling changes: new characters by text layer, and list items hidden. */
export interface SampleFillPlan {
  texts: Map<string, string>
  hidden: string[]
}

/** A small seeded generator, so a plan can be replayed and tested. */
function seededRandom(seed: number): () => number {
  let state = seed >>> 0 || 1
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function shuffled<T>(items: readonly T[], random: () => number): T[] {
  const copy = [...items]
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    const swap = copy[i]
    copy[i] = copy[j]
    copy[j] = swap
  }
  return copy
}

function pick<T>(items: readonly T[], index: number): T {
  const item = items[((index % items.length) + items.length) % items.length]
  if (item === undefined) throw new Error('Empty example pool')
  return item
}

/** A layer's shape for telling list items apart from other children. */
export function signature(graph: SceneGraph, node: SceneNode): string {
  return `${node.type}[${graph
    .getChildren(node.id)
    .map((child) => child.type)
    .join(',')}]`
}

/** Children that repeat the same structure: the items of a list, a grid or a table. */
export function repeatedItems(graph: SceneGraph, parent: SceneNode): SceneNode[][] {
  const groups = new Map<string, SceneNode[]>()
  for (const child of graph.getChildren(parent.id)) {
    if (!child.visible || child.type === 'TEXT' || child.childIds.length === 0) continue
    const key = signature(graph, child)
    groups.set(key, [...(groups.get(key) ?? []), child])
  }
  return [...groups.values()].filter((items) => items.length >= 2)
}

interface TextSlot {
  node: SceneNode
  kind: SampleKind | null
  /** Which record the text belongs to: list items each have their own. */
  record: number
  /** The repeated item holding it, if any. */
  item: string | null
}

/** Where a selected layer stands among siblings that look like it, so items filled one by one differ. */
function siblingIndex(graph: SceneGraph, node: SceneNode): number {
  const parent = node.parentId ? graph.getNode(node.parentId) : undefined
  if (!parent) return 0
  const own = signature(graph, node)
  return graph
    .getChildren(parent.id)
    .filter((child) => signature(graph, child) === own)
    .findIndex((child) => child.id === node.id)
}

function collectSlots(graph: SceneGraph, rootIds: readonly string[]) {
  const slots: TextSlot[] = []
  const items: SceneNode[] = []
  const visit = (node: SceneNode, record: number, item: string | null) => {
    if (!node.visible) return
    if (node.type === 'TEXT') {
      slots.push({ node, kind: classifySampleText(node), record, item })
      return
    }
    const assigned = new Map<string, number>()
    for (const group of repeatedItems(graph, node))
      group.forEach((child, index) => {
        assigned.set(child.id, record * 100 + index)
        items.push(child)
      })
    for (const child of graph.getChildren(node.id)) {
      const childRecord = assigned.get(child.id)
      // The outermost item a text is in names its record: a card's author and email agree.
      if (childRecord !== undefined && item === null) visit(child, childRecord, child.id)
      else visit(child, record, item)
    }
  }
  rootIds.forEach((id, index) => {
    const node = graph.getNode(id)
    if (!node) return
    const record = rootIds.length > 1 ? index : Math.max(0, siblingIndex(graph, node))
    const first = slots.length
    const itemsBefore = items.length
    visit(node, record, null)
    // A selected card is an item of its own, for its title and description; a screen, or a
    // list whose items are records, is not.
    const parent = node.parentId ? graph.getNode(node.parentId) : undefined
    if (node.type !== 'TEXT' && items.length === itemsBefore && parent?.type !== 'CANVAS')
      for (const slot of slots.slice(first)) if (slot.item === null) slot.item = id
  })
  return { slots, items }
}

/** Titles and descriptions of items that their layer names do not announce. */
function assignItemRoles(slots: TextSlot[]) {
  const byItem = new Map<string, TextSlot[]>()
  for (const slot of slots)
    if (slot.item) byItem.set(slot.item, [...(byItem.get(slot.item) ?? []), slot])
  for (const group of byItem.values()) {
    if (group.some((slot) => slot.kind === 'title')) continue
    const loose = group.filter((slot) => slot.kind === null)
    const titles = loose.filter((slot) => itemTextRole(slot.node.text) === 'title')
    const largest = titles.toSorted((a, b) => b.node.fontSize - a.node.fontSize).at(0)
    // Only a title set larger than the item's other text: equal labels are likely buttons.
    const others = group.filter((slot) => slot !== largest)
    if (largest && others.every((slot) => slot.node.fontSize <= largest.node.fontSize))
      if (others.length === 0 || others.some((slot) => slot.node.fontSize < largest.node.fontSize))
        largest.kind = 'title'
    for (const slot of loose)
      if (slot.kind === null && itemTextRole(slot.node.text) === 'description')
        slot.kind = 'description'
  }
}

/** What a list item is about, from the data it holds. */
type ItemTheme = 'product' | 'article' | 'review' | 'generic'

function themeOf(slots: readonly TextSlot[]): ItemTheme {
  const kinds = new Set(slots.map((slot) => slot.kind))
  if (kinds.has('price')) return 'product'
  if ((kinds.has('rating') || kinds.has('stars')) && kinds.has('person')) return 'review'
  if (kinds.has('date') || kinds.has('relative')) return 'article'
  return 'generic'
}

/** The language the selection is written in, by its common words, or the app's. */
function detectLanguage(texts: readonly string[], locale: string): SampleLanguage {
  const counts = { en: 0, fr: 0 }
  for (const text of texts)
    for (const word of text.toLowerCase().split(/[^\p{L}]+/u)) {
      if (STOP_WORDS.en.has(word)) counts.en++
      if (STOP_WORDS.fr.has(word)) counts.fr++
    }
  if (counts.fr > counts.en) return 'fr'
  if (counts.en > counts.fr) return 'en'
  return locale.toLowerCase().startsWith('fr') ? 'fr' : 'en'
}

/** How a number is written in a design: its separators and decimals, kept by replacements. */
interface NumberStyle {
  decimal: string
  group: string
  decimals: number
}

const NUMBER_TOKEN = /\d(?:[\d\s.,  ']*\d)?/

function numberStyle(token: string): NumberStyle {
  const decimalMatch = /([.,])(\d{1,2})$/.exec(token)
  const decimal = decimalMatch?.[1] ?? '.'
  const decimals = decimalMatch?.[2]?.length ?? 0
  const rest = decimalMatch ? token.slice(0, decimalMatch.index) : token
  const group = /[\s  '.,]/.exec(rest)?.[0] ?? (decimal === ',' ? ' ' : ',')
  return { decimal, group, decimals }
}

function parseToken(token: string, style: NumberStyle): number {
  const digits = token
    .replaceAll(new RegExp(`[^\\d${style.decimal === ',' ? ',' : '.'}]`, 'g'), '')
    .replace(style.decimal, '.')
  const value = Number(digits)
  return Number.isFinite(value) ? value : 0
}

function formatNumber(value: number, style: NumberStyle): string {
  const fixed = Math.abs(value).toFixed(style.decimals)
  const [whole = '0', fraction] = fixed.split('.')
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, style.group)
  return `${value < 0 ? '-' : ''}${grouped}${fraction ? style.decimal + fraction : ''}`
}

/** The text with its first number replaced, written the way the design writes numbers. */
export function withNumber(
  text: string,
  next: (value: number, style: NumberStyle) => number | string
) {
  const match = NUMBER_TOKEN.exec(text)
  if (!match) return text
  const style = numberStyle(match[0])
  const result = next(parseToken(match[0], style), style)
  const written = typeof result === 'string' ? result : formatNumber(result, style)
  return text.slice(0, match.index) + written + text.slice(match.index + match[0].length)
}

/** The text with each digit replaced, keeping its format: phone numbers, order numbers. */
function withDigits(text: string, random: () => number): string {
  let first = true
  return text.replace(/\d/g, (digit) => {
    if (first) {
      first = false
      if (text.trimStart().startsWith('+') || digit === '0') return digit
    }
    return String(Math.floor(random() * 10))
  })
}

function ascii(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z]/g, '')
}

function similar(value: number, random: () => number, spread = 2.5): number {
  const base = value > 0 ? value : 20
  return base * (1 / spread + random() * (spread - 1 / spread))
}

interface Writer {
  language: SampleLanguage
  locale: string
  scenario: SampleScenario
  random: () => number
  now: Date
  first: string[]
  last: string[]
  pools: Record<
    'products' | 'articles' | 'items' | 'reviews' | 'descriptions' | 'companies' | 'cities',
    readonly string[]
  >
}

/** The variant of the hard cases a record shows: long, short or large. */
function hardCase(writer: Writer, record: number): 'long' | 'short' | 'large' | null {
  if (writer.scenario !== 'hard') return null
  return (['long', 'short', 'large'] as const)[record % 3] ?? null
}

function person(writer: Writer, record: number, occurrence: number) {
  const index = record + occurrence * 11
  const hard = hardCase(writer, record)
  if (hard === 'long') {
    const name = pick(LONG_NAMES, index)
    const [first = name, ...rest] = name.split(' ')
    return { name, first, last: rest.join(' ') }
  }
  if (hard === 'short') {
    const name = pick(SHORT_NAMES, index)
    return { name, first: name, last: '' }
  }
  const first = pick(writer.first, index)
  const last = pick(writer.last, index * 7 + 3)
  return { name: `${first} ${last}`, first, last }
}

function dateFor(writer: Writer, record: number, occurrence: number): Date {
  const days = Math.floor(writer.random() * 60) + record * 3 + occurrence
  return new Date(writer.now.getTime() - days * 86_400_000)
}

export function writeDate(text: string, date: Date, locale: string): string {
  const separator = /[/.-]/.exec(text)?.[0]
  if (separator && NUMBER_TOKEN.test(text) && !/\p{L}/u.test(text)) {
    const parts = new Intl.DateTimeFormat(locale, {
      day: '2-digit',
      month: '2-digit',
      year: /\d{4}/.test(text) ? 'numeric' : '2-digit'
    }).formatToParts(date)
    return parts
      .filter((part) => part.type !== 'literal')
      .map((part) => part.value)
      .join(separator)
  }
  // A month written out stays written out; an abbreviated one stays abbreviated.
  const long = (/\p{L}{5,}/u.exec(text)?.[0].length ?? 0) > 4
  return new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: long ? 'long' : 'short',
    ...(/\d{4}/.test(text) ? { year: 'numeric' } : {})
  }).format(date)
}

function writeRelative(writer: Writer, record: number): string {
  const steps: ReadonlyArray<readonly [number, Intl.RelativeTimeFormatUnit]> = [
    [-2, 'minute'],
    [-18, 'minute'],
    [-1, 'hour'],
    [-5, 'hour'],
    [-1, 'day'],
    [-3, 'day'],
    [-1, 'week'],
    [-2, 'week']
  ]
  const [value, unit] = pick(steps, record + Math.floor(writer.random() * 2))
  return new Intl.RelativeTimeFormat(writer.locale, { numeric: 'auto' }).format(value, unit)
}

function writeTime(text: string, random: () => number): string {
  const twelve = /[ap]\.?m/i.test(text)
  const hour = 7 + Math.floor(random() * 12)
  const minute = Math.floor(random() * 12) * 5
  const separator = text.includes('h') ? 'h' : ':'
  const padded = String(minute).padStart(2, '0')
  if (!twelve) return `${String(hour).padStart(text.length >= 5 ? 2 : 1, '0')}${separator}${padded}`
  const morning = hour < 12
  let suffix = morning ? 'AM' : 'PM'
  if (/\./.test(text)) suffix = morning ? 'a.m.' : 'p.m.'
  const space = /\s[ap]/i.test(text) ? ' ' : ''
  return `${hour % 12 || 12}${separator}${padded}${space}${/[a-z]m/.test(text) ? suffix.toLowerCase() : suffix}`
}

function longer(text: string, more: string): string {
  return `${text} ${more}`
}

function writeCount(writer: Writer, text: string, record: number): string {
  const hard = hardCase(writer, record)
  return withNumber(text, (value) => {
    if (writer.scenario === 'empty' || hard === 'short') return 0
    if (hard === 'long') return '999+'
    if (hard === 'large') return Math.round(similar(value, writer.random) * 1000 + 1_000_000)
    if (writer.scenario === 'loaded')
      return value < 100 && /^\d+$/.test(text.trim())
        ? '99+'
        : Math.round(similar(value, writer.random) * 25)
    const next = similar(value, writer.random)
    return value % 1 === 0 ? Math.max(1, Math.round(next)) : next
  })
}

/** What a text layer is filled with, given its place: which record, which of its kind there. */
interface WriteContext {
  writer: Writer
  slot: TextSlot
  text: string
  occurrence: number
  theme: ItemTheme
  hard: ReturnType<typeof hardCase>
  /** Where in a pool its record and occurrence pick from. */
  index: number
}

function titlePool(writer: Writer, theme: ItemTheme): readonly string[] {
  if (theme === 'product') return writer.pools.products
  if (theme === 'article') return writer.pools.articles
  return writer.pools.items
}

function writeTitle({ writer, theme, index, hard }: WriteContext): string {
  const pool = titlePool(writer, theme)
  const title = pick(pool, index)
  if (hard === 'long') return longer(title, `— ${pick(pool, index + 3).toLowerCase()}`)
  if (hard === 'short') return title.split(' ')[0] ?? title
  return title
}

function writeBody({ writer, slot, theme, index, hard }: WriteContext): string {
  const reviews = slot.kind === 'review' || theme === 'review'
  const pool = reviews ? writer.pools.reviews : writer.pools.descriptions
  const body = pick(pool, index)
  if (hard === 'long') return [body, pick(pool, index + 1), pick(pool, index + 2)].join(' ')
  if (hard === 'short') return writer.language === 'fr' ? 'Top.' : 'Great.'
  return body
}

function writePrice({ writer, text, hard }: WriteContext): string {
  return withNumber(text, (value, style) => {
    if (hard === 'short') return 0
    if (hard === 'large') return 12_499.99
    const next = similar(value, writer.random, 2)
    return style.decimals > 0 ? Math.round(next) - 0.01 : Math.round(next)
  })
}

function writeStars({ writer, text, hard }: WriteContext): string {
  const full = hard === 'short' ? 0 : 3 + Math.floor(writer.random() * 3)
  const filled = text.includes('⭐') ? '⭐' : '★'
  if (!text.includes('☆')) return filled.repeat(Math.max(1, full))
  return filled.repeat(full) + '☆'.repeat(Math.max(0, 5 - full))
}

function writeEmail({ writer, slot, occurrence }: WriteContext): string {
  const who = person(writer, slot.record, occurrence)
  const domain = pick(EMAIL_DOMAINS, slot.record)
  return `${compact([ascii(who.first), ascii(who.last)]).join('.')}@${domain}`
}

const WRITERS: Record<SampleKind, (context: WriteContext) => string> = {
  person: ({ writer, slot, occurrence }) => person(writer, slot.record, occurrence).name,
  email: writeEmail,
  username: ({ writer, slot, occurrence }) => {
    const who = person(writer, slot.record, occurrence)
    return `@${ascii(who.first)}${ascii(who.last).slice(0, 3)}`
  },
  phone: ({ writer, text }) => withDigits(text, writer.random),
  code: ({ writer, text }) => withDigits(text, writer.random),
  url: ({ writer, text, index }) => {
    const company = ascii(pick(writer.pools.companies, index))
    return text.includes('://') ? `https://${company}.com` : `${company}.com`
  },
  company: ({ writer, index, hard }) => {
    const company = pick(writer.pools.companies, index)
    return hard === 'long' ? `${company} International Holdings Group` : company
  },
  job: ({ writer, index }) => pick(JOB_TITLES[writer.language], index),
  city: ({ writer, index, hard }) =>
    hard === 'long' ? 'Llanfairpwllgwyngyll' : pick(writer.pools.cities, index),
  status: ({ writer, index }) => pick(STATUSES[writer.language], index),
  price: writePrice,
  percent: ({ writer, text }) =>
    withNumber(text, (value) => Math.round(similar(value, writer.random) * 10) / 10),
  rating: ({ writer, text, hard }) =>
    withNumber(text, (_value, style) => {
      if (hard === 'short') return 0
      const rating = 3.6 + writer.random() * 1.4
      return formatNumber(rating, { ...style, decimals: style.decimals || 1 })
    }),
  stars: writeStars,
  time: ({ writer, text }) => writeTime(text, writer.random),
  relative: ({ writer, slot }) => writeRelative(writer, slot.record),
  date: ({ writer, text, slot, occurrence }) =>
    writeDate(text, dateFor(writer, slot.record, occurrence), writer.locale),
  count: ({ writer, text, slot }) => writeCount(writer, text, slot.record),
  title: writeTitle,
  description: writeBody,
  review: writeBody
}

function writeText(
  writer: Writer,
  slot: TextSlot,
  occurrence: number,
  theme: ItemTheme
): string | null {
  if (!slot.kind) return null
  return WRITERS[slot.kind]({
    writer,
    slot,
    text: slot.node.text.trim(),
    occurrence,
    theme,
    hard: hardCase(writer, slot.record),
    index: slot.record + occurrence * 5
  })
}

/**
 * The examples that would fill the selected layers: each text layer holding data, such as a name,
 * a price, a date or a review, gets new data of the same kind, and each item of a list its own
 * record, so a card's author and email belong together. Labels such as buttons are left alone.
 */
export function planSampleFill(
  graph: SceneGraph,
  rootIds: readonly string[],
  options: SampleFillOptions = {}
): SampleFillPlan {
  const scenario = options.scenario ?? 'realistic'
  const { slots, items } = collectSlots(graph, rootIds)
  if (scenario === 'empty') return emptyPlan(slots, items)
  assignItemRoles(slots)
  const writer = createWriter(slots, scenario, options)

  const byItem = new Map<string, TextSlot[]>()
  for (const slot of slots)
    if (slot.item) byItem.set(slot.item, [...(byItem.get(slot.item) ?? []), slot])
  const themes = new Map([...byItem].map(([item, group]) => [item, themeOf(group)]))

  const plan: SampleFillPlan = { texts: new Map(), hidden: [] }
  const occurrences = new Map<string, number>()
  for (const slot of slots) {
    if (!slot.kind) continue
    const key = `${slot.record}:${slot.kind}`
    const occurrence = occurrences.get(key) ?? 0
    occurrences.set(key, occurrence + 1)
    const theme = (slot.item && themes.get(slot.item)) || 'generic'
    const next = writeText(writer, slot, occurrence, theme)
    if (next !== null && next !== slot.node.text) plan.texts.set(slot.node.id, next)
  }
  return plan
}

/** A first visit: no list item left, every count at zero. */
function emptyPlan(slots: readonly TextSlot[], items: readonly SceneNode[]): SampleFillPlan {
  const hidden = items.map((item) => item.id)
  const texts = new Map<string, string>()
  for (const slot of slots)
    if (slot.kind === 'count' && !hidden.includes(slot.item ?? ''))
      texts.set(
        slot.node.id,
        withNumber(slot.node.text, () => 0)
      )
  return { texts, hidden }
}

function createWriter(
  slots: readonly TextSlot[],
  scenario: SampleScenario,
  options: SampleFillOptions
): Writer {
  const random = seededRandom(options.seed ?? 1)
  const locale = options.locale ?? 'en'
  const language = detectLanguage(
    slots.map((slot) => slot.node.text),
    locale
  )
  return {
    language,
    // Dates and times follow the design's language when it is one examples are written in.
    locale: locale.toLowerCase().startsWith(language) ? locale : language,
    scenario,
    random,
    now: options.now ?? new Date(),
    first: shuffled(FIRST_NAMES, random),
    last: shuffled(LAST_NAMES, random),
    pools: {
      products: shuffled(PRODUCT_NAMES[language], random),
      articles: shuffled(ARTICLE_TITLES[language], random),
      items: shuffled(ITEM_TITLES[language], random),
      reviews: shuffled(REVIEWS[language], random),
      descriptions: shuffled(DESCRIPTIONS[language], random),
      companies: shuffled(COMPANIES, random),
      cities: shuffled(CITIES, random)
    }
  }
}
