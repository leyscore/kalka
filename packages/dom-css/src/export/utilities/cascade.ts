import type { HTMLState } from '@kalka/scene-graph'

import { plain } from './browser'
import { declarationUtilities } from './declaration'
import { crosses, holds, INITIAL, longhands, overlaps, type Said } from './longhands'
import { variantOf, wins, type Marked, type StateOf, type Variant } from './variants'

/** What a rule, or the `style` attribute, sets on an element. */
export interface StyleRule extends Pick<HTMLState, 'media' | 'states' | 'pseudo'> {
  declarations: HTMLState['declarations']
}

/** A value in the cascade: the higher its place, the more it wins over. */
interface Placed {
  value: string
  place: number
}

/** What an element is in one state of its own. */
interface Layer {
  variant: Variant
  isRest: boolean
  values: Map<string, Placed>
}

/** Declarations marked `!important` win over every one that is not. */
const IMPORTANT = 1_000_000

function put(values: Map<string, Placed>, [name, value]: Said, place: number): void {
  const known = values.get(name)
  if (known && known.place > place) return
  for (const [other, placed] of values)
    if (holds(name, other) && placed.place < place) values.delete(other)
  // What wins comes last, so a part said after the whole stays after it.
  values.delete(name)
  values.set(name, { value, place })
}

/** Whether anything set at rest hides what a state sets of a property. */
function isHidden(rest: Layer | undefined, name: string, place: number): boolean {
  if (!rest) return false
  for (const [other, placed] of rest.values)
    if (placed.place > place && (other === name || holds(other, name))) return true
  return false
}

/** The layers of an element, or of one of its pseudo-elements, at rest first. */
function layersOf(
  rules: readonly StyleRule[],
  start: ReadonlyMap<string, string>,
  pseudo: string | null,
  { markOf, isTurned }: Pick<StyledElement, 'markOf' | 'isTurned'>
): Layer[] {
  const layers = new Map<string, Layer>()
  const layerOf = (rule: Pick<StyleRule, 'media' | 'states'>): Layer => {
    const variant = variantOf(rule, pseudo, markOf)
    const known = layers.get(variant.prefix)
    if (known) return known
    const isRest = rule.media.length === 0 && rule.states.length === 0
    const layer = { variant, isRest, values: new Map<string, Placed>() }
    layers.set(variant.prefix, layer)
    return layer
  }
  const rest = layerOf({ media: [], states: [] })
  for (const [name, value] of start) rest.values.set(name, { value, place: -1 })
  for (const [at, rule] of rules.entries()) {
    const layer = layerOf(rule)
    for (const { name, value, important } of rule.declarations)
      for (const said of longhands(name, value, isTurned))
        put(layer.values, said, at + (important ? IMPORTANT : 0))
  }
  return [...layers.values()]
}

/** Whether a value is what an element has without it, by Tailwind's base styles or by CSS. */
function isGiven(base: ReadonlyMap<string, string>, name: string, value: string): boolean {
  const given = base.get(name) ?? (name in INITIAL ? INITIAL[name] : undefined)
  return given !== undefined && plain(given) === plain(value)
}

/** Takes out what is said for nothing: what is as it would be anyway, or never wins. */
function trimmed(layers: readonly Layer[], base: ReadonlyMap<string, string>): void {
  const rest = layers.find(({ isRest }) => isRest)
  for (const layer of layers) {
    if (layer.isRest) continue
    for (const [name, { place }] of layer.values)
      if (isHidden(rest, name, place)) layer.values.delete(name)
  }
  for (const [name, { value }] of rest?.values ?? [])
    if (isGiven(base, name, value) && !isPartOfWhole(rest, name)) rest?.values.delete(name)
  for (const layer of layers) {
    if (layer.isRest) continue
    const others = layers.filter((other) => other !== layer)
    for (const [name, { value }] of layer.values) {
      const changes = others.some(({ values }) =>
        [...values.keys()].some((it) => overlaps(it, name))
      )
      if (!changes && isGiven(base, name, value)) layer.values.delete(name)
    }
  }
}

/** Whether a shorthand of the same layer that could not be told apart sets the property too. */
const isPartOfWhole = (layer: Layer | undefined, name: string): boolean =>
  [...(layer?.values.keys() ?? [])].some((other) => holds(other, name))

/**
 * The properties of each layer that have to be `!important` for the one that wins in the page to
 * win among utilities, which Tailwind orders in a way of its own.
 */
function forcedIn(layers: readonly Layer[]): Map<Layer, Set<string>> {
  const forced = new Map(layers.map((layer) => [layer, new Set<string>()]))
  const said = layers
    .flatMap((layer) => [...layer.values].map(([name, { place }]) => ({ layer, name, place })))
    .toSorted((a, b) => a.place - b.place)
  for (const [at, one] of said.entries()) {
    const loses = said.slice(0, at).some((other) => {
      if (!overlaps(one.name, other.name)) return false
      if (forced.get(other.layer)?.has(other.name)) return true
      // In one layer the order is right but for a part of a whole, which Tailwind may put first.
      if (other.layer === one.layer)
        return holds(other.name, one.name) || crosses(other.name, one.name)
      return !wins(one.layer.variant, other.layer.variant)
    })
    if (loses) forced.get(one.layer)?.add(one.name)
  }
  return forced
}

export interface StyledElement {
  rules: readonly StyleRule[]
  /** What it has before the page's rules. */
  browser: ReadonlyMap<string, string>
  /** What it has in a page with Tailwind and no utility. */
  base: ReadonlyMap<string, string>
  markOf: (state: StateOf) => Marked | null
  /** Whether text can run another way than from left to right and down. */
  isTurned: boolean
  /** Whether its attributes give it a size of its own, as a picture's can. */
  isSized: boolean
}

const PSEUDO_BASE = new Map(
  [
    ['margin', '0'],
    ['padding', '0'],
    ['border', '0 solid']
  ].flatMap(([name, value]) => longhands(name, value))
)

const SIZED = /^(?:(?:min-|max-)?(?:width|height)|flex-basis)$/
const BOXED = /^(?:padding|border)-.*(?:top|right|bottom|left|width)/

/** Whether an element has both a size and what `box-sizing` is about. */
function needsBox(layers: readonly Layer[], isSized = false): boolean {
  const names = layers.flatMap(({ values }) => [...values.keys()])
  return (
    (isSized || names.some((name) => SIZED.test(name))) && names.some((name) => BOXED.test(name))
  )
}

const written = (layers: readonly Layer[]): string[] => {
  const forced = forcedIn(layers)
  const sorted = layers.toSorted(
    (a, b) => Number(wins(a.variant, b.variant)) - Number(wins(b.variant, a.variant))
  )
  return sorted.flatMap((layer) => {
    const said = [...layer.values].map(([name, { value }]): Said => [name, value])
    return declarationUtilities(said, forced.get(layer)).map((it) => layer.variant.prefix + it)
  })
}

/** The utilities that draw an element as the rules of its page do. */
export function utilitiesOf(element: StyledElement): string[] {
  const { rules, browser, base, isSized } = element
  const start = new Map(browser)
  if (!start.has('box-sizing')) start.set('box-sizing', 'content-box')
  const own = layersOf(
    rules.filter(({ pseudo }) => pseudo === null),
    start,
    null,
    element
  )
  trimmed(own, new Map([['box-sizing', 'border-box'], ...base]))
  if (!needsBox(own, isSized)) for (const { values } of own) dropPlainBox(values)
  const beside = (['before', 'after'] as const).flatMap((pseudo) => {
    const drawn = rules.filter((rule) => rule.pseudo === pseudo)
    const content = drawn.flatMap(({ declarations }) =>
      declarations.filter((it) => it.name === 'content')
    )
    if (!content.some(({ value }) => !/^(?:none|normal)$/i.test(value))) return []
    const from = new Map([...PSEUDO_BASE, ['box-sizing', 'content-box'] as const])
    const layers = layersOf(drawn, from, pseudo, element)
    trimmed(layers, new Map([['box-sizing', 'border-box'], ...PSEUDO_BASE]))
    if (!needsBox(layers)) for (const { values } of layers) dropPlainBox(values)
    return written(layers)
  })
  return [...written(own), ...beside]
}

/** Drops a `content-box` that a page only has because it says nothing else. */
function dropPlainBox(values: Map<string, Placed>): void {
  if (values.get('box-sizing')?.place === -1) values.delete('box-sizing')
}
