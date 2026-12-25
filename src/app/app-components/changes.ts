import { groupBy } from 'es-toolkit'

import { declarationUtilities } from '@kalka/dom-css/export'
import type { WrittenHTML } from '@kalka/scene-graph'

import { longhands, rulesOf, winner, type CascadedRule } from './cascade'
import type { ElementEdit, ElementMarks } from './code'
import { authoredColor, colorPixel } from './color'
import type { Declaration, SourceChange } from './native'
import { withPage, type LaidOut } from './page'

export interface ChangeContext {
  component: string
  marks: ElementMarks
  hasTailwind: boolean
  colors: Readonly<Record<string, string>>
  width: number
}

/** What an element is to look like once the app's files say so. */
export interface Wanted {
  element: number
  /** The element of the edited code that shows it. */
  shownBy: number
  values: Map<string, string>
}

const PREFIX: Readonly<Record<string, string>> = {
  'background-color': 'bg',
  color: 'text',
  fill: 'fill',
  stroke: 'stroke'
}

/** One element of a page, with the rules that apply to it. */
class StyledElement {
  readonly classes: string[]
  private readonly rules: CascadedRule[]
  private readonly view: Window

  constructor(
    private readonly element: HTMLElement,
    rules: readonly CascadedRule[],
    private readonly hasTailwind: boolean,
    private readonly colors: Readonly<Record<string, string>>
  ) {
    const view = element.ownerDocument.defaultView
    if (!view) throw new Error('The page has no window.')
    this.view = view
    this.classes = [...element.classList]
    this.rules = rules.filter(({ selector }) => {
      try {
        return element.matches(selector)
      } catch {
        return false
      }
    })
  }

  /** The class a rule is for and nothing else, as utilities are. */
  private classOf({ selector, layer }: CascadedRule): string | null {
    if (!this.hasTailwind || (layer !== null && !/(?:^|\.)utilities$/.test(layer))) return null
    return this.classes.find((name) => selector === `.${CSS.escape(name)}`) ?? null
  }

  private winnerFor(name: string): CascadedRule | null {
    return winner(this.rules.filter(({ style }) => longhands(style).has(name)))
  }

  /** The value of a property as the page computes it. */
  computed(name: string): string {
    return this.view.getComputedStyle(this.element).getPropertyValue(name)
  }

  /** What a value comes to on this element, so that two ways to say it compare equal. */
  private resolved(name: string, value: string): string {
    const { style } = this.element
    const own = style.getPropertyValue(name)
    const priority = style.getPropertyPriority(name)
    style.setProperty(name, value, 'important')
    const result = this.computed(name)
    if (own) style.setProperty(name, own, priority)
    else style.removeProperty(name)
    return result
  }

  /** The class of a color: by the name the app has for it, or as it is. */
  private colorClass(prefix: string, name: string, value: string): string {
    const wanted = colorPixel(value)
    const token = Object.entries(this.colors).findLast(
      ([, color]) => wanted !== null && colorPixel(this.resolved(name, color)) === wanted
    )?.[0]
    return `${prefix}-${token ?? `[${authoredColor(value).replace(/\s+/g, '')}]`}`
  }

  private utilitiesFor(values: ReadonlyMap<string, string>): string[] {
    const left = new Map(values)
    const named: string[] = []
    const sides = ['top', 'right', 'bottom', 'left'].map((side) => `border-${side}-color`)
    const border = left.get(sides[0])
    if (border && sides.every((side) => left.get(side) === border)) {
      named.push(this.colorClass('border', sides[0], border))
      for (const side of sides) left.delete(side)
    }
    for (const [name, value] of values) {
      if (!(name in PREFIX)) continue
      named.push(this.colorClass(PREFIX[name], name, value))
      left.delete(name)
    }
    return [...named, ...declarationUtilities([...left])]
  }

  /** Classes to take away and to add for some new values. */
  utilities(values: ReadonlyMap<string, string>): NonNullable<SourceChange['utilities']> {
    const remove: string[] = []
    const near = new Set<string>()
    const all = new Map(values)
    const families = new Set([...values.keys()].map((name) => name.split('-')[0]))
    for (const rule of this.rules) {
      const token = this.classOf(rule)
      if (!token) continue
      const said = longhands(rule.style)
      const names = [...said.keys()].filter((name) => !name.startsWith('--'))
      if (names.some((name) => families.has(name.split('-')[0]))) near.add(token)
      if (!names.some((name) => values.has(name))) continue
      remove.push(token)
      // What else the class said stays, in classes of its own.
      for (const name of names) {
        if (all.has(name) || this.winnerFor(name) !== rule) continue
        const value = said.get(name) ?? ''
        const isPlain = value !== '' && !/var\(|calc\(/.test(value)
        all.set(name, isPlain ? value : this.computed(name))
      }
    }
    const add = this.utilitiesFor(all)
    return {
      remove: remove.filter((token) => !add.includes(token)),
      near: [...near].filter((token) => !remove.includes(token)),
      add: add.filter((token) => !this.classes.includes(token) || remove.includes(token))
    }
  }

  /** The selector of the app's own rule that a property is to be changed in, if it has one. */
  ownRule(name: string): string | null {
    const isOwn = (rule: CascadedRule) =>
      this.classOf(rule) === null &&
      rule.selector.split(',').some((one) => /\.|\[data-v-/.test(one))
    const wins = this.winnerFor(name)
    if (wins && this.classOf(wins) !== null) return null
    const rule = wins && isOwn(wins) ? wins : winner(this.rules.filter(isOwn))
    return (
      rule?.selector
        .split(',')
        .findLast((one) => this.element.matches(one))
        ?.trim() ?? null
    )
  }
}

const parsedStyle = ({ page }: LaidOut, css: string) => {
  const element = page.createElement('i')
  element.style.cssText = css
  return longhands(element.style)
}

/**
 * What an element's own style says after an edit that it did not before, and that shows: a frame
 * made taller also says the width it already had, which is none of the app's concern.
 */
function changedValues(
  laid: LaidOut,
  element: HTMLElement,
  { before, after }: NonNullable<ElementEdit['style']>
) {
  const looks = () => {
    const style = laid.styleOf(element)
    return new Map(Array.from(style, (name) => [name, style.getPropertyValue(name)]))
  }
  const shown = looks()
  element.style.cssText = after
  const edited = looks()
  element.style.cssText = before
  const was = parsedStyle(laid, before)
  const values = new Map<string, string>()
  const inline = new Map<string, string>()
  for (const [name, value] of parsedStyle(laid, after)) {
    if (value === '' || was.get(name) === value || shown.get(name) === edited.get(name)) continue
    // What the app itself says inline stays there.
    if (was.has(name)) inline.set(name, value)
    else values.set(name, value)
  }
  return { values, inline }
}

const declared = (values: Iterable<readonly [string, string]>): Declaration[] =>
  collapsed([...values].map(([name, value]) => ({ name, value: authoredColor(value) })))

/** Four sides that say the same as one property, as their author would write them. */
function collapsed(declarations: Declaration[]): Declaration[] {
  const FAMILIES = [
    { name: 'padding', part: /^padding-(?:top|right|bottom|left)$/ },
    { name: 'margin', part: /^margin-(?:top|right|bottom|left)$/ },
    { name: 'border-radius', part: /^border-(?:top|bottom)-(?:left|right)-radius$/ },
    { name: 'border-color', part: /^border-(?:top|right|bottom|left)-color$/ },
    { name: 'border-width', part: /^border-(?:top|right|bottom|left)-width$/ },
    { name: 'border-style', part: /^border-(?:top|right|bottom|left)-style$/ }
  ]
  return FAMILIES.reduce((left, { name, part }) => {
    const own = left.filter((one) => part.test(one.name))
    const isOne = own.length === 4 && own.every(({ value }) => value === own[0].value)
    return isOne
      ? [...left.filter((one) => !own.includes(one)), { name, value: own[0].value }]
      : left
  }, declarations)
}

/** Turns edits of a component on the canvas into changes of the app's own classes and rules. */
export function sourceChanges(
  before: WrittenHTML,
  edits: readonly ElementEdit[],
  { component, marks, hasTailwind, colors, width }: ChangeContext
): Promise<{ changes: SourceChange[]; wanted: Wanted[] }> {
  return withPage(before, width, (laid) => {
    const rules = rulesOf(laid.page)
    const changes: SourceChange[] = []
    const wanted: Wanted[] = []
    for (const { element: id, shownBy = id, style, words } of edits) {
      const element = laid.element(id)
      const base = {
        marks: marks.get(id) ?? [],
        component,
        classes: [...(element?.classList ?? [])]
      }
      if (words) changes.push({ ...base, words })
      if (!style || !element) continue
      const { values, inline } = changedValues(laid, element, style)
      wanted.push({ element: id, shownBy, values: new Map([...values, ...inline]) })
      if (inline.size > 0) changes.push({ ...base, declarations: declared(inline) })
      if (values.size === 0) continue
      const styled = new StyledElement(element, rules, hasTailwind, colors)
      const byRule = groupBy([...values], ([name]) => styled.ownRule(name) ?? '')
      for (const [rule, own] of Object.entries(byRule))
        changes.push({
          ...base,
          declarations: declared(own),
          ...(rule && { rule }),
          ...(hasTailwind && { utilities: styled.utilities(new Map(own)) })
        })
    }
    return { changes, wanted }
  })
}

const NUMBERS = /-?[\d.]+(?:e-?\d+)?/g

/** Whether two computed values look the same: numbers a hair apart do. */
function looksSame(one: string, other: string): boolean {
  if (one === other) return true
  const color = colorPixel(one)
  if (color !== null) return color === colorPixel(other)
  if (one.replace(NUMBERS, '#') !== other.replace(NUMBERS, '#')) return false
  const others = other.match(NUMBERS) ?? []
  return (one.match(NUMBERS) ?? []).every((n, at) => Math.abs(Number(n) - Number(others[at])) < 0.6)
}

/** What of an edit does not show once the app draws its component again, by property. */
export async function missingFrom(
  drawn: WrittenHTML,
  edited: WrittenHTML,
  wanted: readonly Wanted[],
  width: number
): Promise<string[]> {
  const read = (code: WrittenHTML, key: 'element' | 'shownBy') =>
    withPage(code, width, ({ element, styleOf }) =>
      wanted.map(({ values, ...ids }) => {
        const found = element(ids[key])
        const style = found && styleOf(found)
        return [...values.keys()].map(
          (name) => [name, style?.getPropertyValue(name) ?? ''] as const
        )
      })
    )
  const [is, meant] = await Promise.all([read(drawn, 'element'), read(edited, 'shownBy')])
  return meant.flatMap((values, at) =>
    values.flatMap(([name, value], index) => (looksSame(is[at][index][1], value) ? [] : [name]))
  )
}
