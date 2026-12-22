import type { DesignStyleDeclaration } from '#dom-css/types'
import { omit } from 'es-toolkit/object'
import { isEmptyObject } from 'es-toolkit/predicate'

import type { VariantLayer } from './layers'
import type { StateCondition, StateElement, StateRule } from './types'

/** A variant other than the one at rest: when it shows, and its layers by key. */
export interface ConditionalVariant {
  conditions: StateCondition[]
  layers: Map<string, VariantLayer>
}

/** What to declare over `base` to get `drawn`; what only `base` sets is `unset`. */
export function difference(
  base: DesignStyleDeclaration,
  drawn: DesignStyleDeclaration
): DesignStyleDeclaration {
  const changed = Object.entries(drawn).filter(([property, value]) => base[property] !== value)
  const gone = Object.keys(omit(base, Object.keys(drawn)))
  return Object.fromEntries([...changed, ...gone.map((property) => [property, 'unset'])])
}

/** A rule being worked out, its conditions also as text so that they can be compared. */
interface Draft {
  rule: StateRule
  tests: string[]
}

const testsOf = (conditions: StateCondition[]) => conditions.map((it) => JSON.stringify(it))

const sameTests = (a: string[], b: string[]) =>
  a.length === b.length && a.every((test, at) => test === b[at])

/** Whether whatever passes all of `tests` also passes these fewer ones. */
const isWider = (fewer: string[], tests: string[]) =>
  fewer.length < tests.length && fewer.every((test) => tests.includes(test))

/** The look of one shared layer in one variant. */
class LayerLook {
  readonly #base: DesignStyleDeclaration
  /** What the variant draws, or undefined where it lacks the layer. */
  readonly #drawn: DesignStyleDeclaration | undefined
  readonly #hiddenAtRest: boolean

  constructor(element: StateElement, layer: VariantLayer | undefined, hiddenAtRest: boolean) {
    this.#base = element.base
    this.#hiddenAtRest = hiddenAtRest
    if (!layer) return
    const drawn = layer.element.inlineStyle ?? {}
    // A layer hidden at rest is there again, with whatever display its tag has by itself.
    this.#drawn =
      hiddenAtRest && !Object.hasOwn(drawn, 'display') ? { ...drawn, display: 'revert' } : drawn
  }

  /** What the variant changes on the layer. One it lacks is hidden, if it is not already. */
  changes(): DesignStyleDeclaration {
    if (this.#drawn) return difference(this.#base, this.#drawn)
    return this.#hiddenAtRest ? {} : { display: 'none' }
  }

  /** What to declare for a property so that it comes out the way the variant has it. */
  value(property: string): string {
    if (this.#drawn) return Object.hasOwn(this.#drawn, property) ? this.#drawn[property] : 'unset'
    return property === 'display' ? 'none' : (this.#base[property] ?? 'unset')
  }
}

/**
 * Writes what each variant changes on a layer as rules.
 *
 * A variant's rule never applies alone: `small and pressed` also gets what `small` sets. So a rule
 * states its own value for whatever a wider rule sets, and in the end leaves out the values that
 * all wider rules setting them agree on. More conditions give a more specific selector, which is
 * what makes the narrower rule win.
 */
export function variantRules(
  element: StateElement,
  variants: readonly ConditionalVariant[],
  hiddenAtRest: boolean
): StateRule[] {
  const drafts: Draft[] = []
  const looks = variants.map(({ conditions, layers }) => ({
    conditions,
    tests: testsOf(conditions),
    look: new LayerLook(element, layers.get(element.key), hiddenAtRest)
  }))
  for (const { conditions, tests, look } of looks) {
    const style = look.changes()
    if (!isEmptyObject(style)) drafts.push({ rule: { conditions, style }, tests })
  }

  for (const { conditions, tests, look } of looks) {
    const own = drafts.find((draft) => sameTests(draft.tests, tests))
    const missing: DesignStyleDeclaration = {}
    for (const wider of drafts) {
      if (!isWider(wider.tests, tests)) continue
      for (const property of Object.keys(wider.rule.style))
        if (!own || !Object.hasOwn(own.rule.style, property))
          missing[property] = look.value(property)
    }
    if (own) Object.assign(own.rule.style, missing)
    else if (!isEmptyObject(missing)) drafts.push({ rule: { conditions, style: missing }, tests })
  }

  return drafts.flatMap(({ rule, tests }) => {
    const wider = drafts.filter((other) => isWider(other.tests, tests))
    const style: DesignStyleDeclaration = {}
    for (const [property, value] of Object.entries(rule.style)) {
      const setters = wider.filter((other) => property in other.rule.style)
      const given =
        setters.length > 0 && setters.every((other) => other.rule.style[property] === value)
      if (!given) style[property] = value
    }
    return isEmptyObject(style) ? [] : [{ conditions: rule.conditions, style }]
  })
}
