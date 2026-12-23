import type { HTMLState } from '@kalka/scene-graph'

/** A state an element of the page has to be in, by the element and the name of its class. */
export type StateOf = HTMLState['states'][number]

/** When a style applies, as Tailwind's variants say it and as it orders them. */
export interface Variant {
  /** `max-md:group-hover/card:`, empty for a style at rest. */
  prefix: string
  /** How many pseudo-classes it adds, which make a utility win before their order is looked at. */
  weight: number
  /** The places of its variants among Tailwind's, the last one first. */
  order: readonly number[]
}

/** The variants with a place of their own, as Tailwind orders them. */
const ORDER = [
  'group',
  'peer',
  'checked',
  'focus-within',
  'hover',
  'focus',
  'focus-visible',
  'active',
  'disabled',
  'motion-safe',
  'motion-reduce',
  'max',
  'min',
  'dark',
  'print',
  'own'
] as const

/** Wider than any window, so each kind of variant keeps its places apart from the next. */
const KIND = 100_000

const placeOf = (name: (typeof ORDER)[number], within = 0) => ORDER.indexOf(name) * KIND + within

const NAMED: ReadonlyMap<string, [string, (typeof ORDER)[number]]> = new Map([
  ['(prefers-color-scheme:dark)', ['dark', 'dark']],
  ['(prefers-reduced-motion:reduce)', ['motion-reduce', 'motion-reduce']],
  ['(prefers-reduced-motion:no-preference)', ['motion-safe', 'motion-safe']],
  ['print', ['print', 'print']]
])

type Part = readonly [variant: string, place: number]

const WIDTHS =
  /^(?:(?:only )?screen and )?\(\s*(?:(min|max)-width\s*:\s*([.\d]+)px|width\s*(<=|>=|<)\s*([.\d]+)px)\s*\)(?:\s*and\s*(.+))?$/i

/** Widths that go to a whole pixel: `max-[601px]` is every window up to 600px wide. */
function below(width: number): number {
  return Number.isInteger(width) ? width + 1 : Math.ceil(width)
}

function widthParts(asked: string): Part[] | null {
  const found = WIDTHS.exec(asked)
  if (!found) return null
  const [, , width = found[4], operator, , more] = found
  const least = found.at(1)?.toLowerCase() === 'min' || operator === '>='
  const pixels = operator === '<' || least ? Number(width) : below(Number(width))
  const part: Part = least
    ? [`min-[${pixels}px]`, placeOf('min', pixels)]
    : [`max-[${pixels}px]`, placeOf('max', KIND - 1 - pixels)]
  const rest = more ? widthParts(more) : []
  return rest && [part, ...rest]
}

/** An at-rule as a variant of its own, where a space is `_`. */
function ownVariant(head: string): string {
  return `[${head.trim().replaceAll('_', '\\_').replaceAll(/\s+/g, '_')}]`
}

function mediaParts(head: string): Part[] {
  const asked = head.replace(/^@media\s*/i, '').trim()
  if (asked !== head.trim()) {
    const named = NAMED.get(asked.toLowerCase().replaceAll(/\s+/g, ''))
    if (named) return [[named[0], placeOf(named[1])]]
    const widths = widthParts(asked)
    if (widths) return widths
  }
  return [[ownVariant(head), placeOf('own')]]
}

/** How a state of another element is asked for: by a group it is, or as one before it. */
export interface Marked {
  kind: 'group' | 'peer'
  name: string
}

function statePart({ name }: StateOf, marked: Marked | null): Part {
  const place = ORDER.find((known) => known === name) ?? 'hover'
  return marked
    ? [`${marked.kind}-${name}/${marked.name}`, placeOf(marked.kind, ORDER.indexOf(place))]
    : [name, placeOf(place)]
}

/** The variant of a rule; `markOf` names the elements whose state another one looks at. */
export function variantOf(
  { media, states }: Pick<HTMLState, 'media' | 'states'>,
  pseudo: string | null,
  markOf: (state: StateOf) => Marked | null
): Variant {
  const parts = [
    ...media.flatMap(({ text }) => mediaParts(text)),
    ...states.map((state) => statePart(state, markOf(state)))
  ]
  const names = [...new Set(parts.map(([name]) => name)), ...(pseudo ? [pseudo] : [])]
  return {
    prefix: names.map((name) => `${name}:`).join(''),
    weight: states.length,
    order: parts.map(([, place]) => place).toSorted((a, b) => b - a)
  }
}

/** Whether Tailwind has the utilities of one variant win over the other's; neither for a tie. */
export function wins(a: Variant, b: Variant): boolean {
  if (a.weight !== b.weight) return a.weight > b.weight
  for (let at = 0; at < Math.max(a.order.length, b.order.length); at++) {
    const difference = (a.order[at] ?? -1) - (b.order[at] ?? -1)
    if (difference !== 0) return difference > 0
  }
  return false
}
