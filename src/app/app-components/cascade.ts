/** A rule of a page as the browser has it, with what decides whether it wins. */
export interface CascadedRule {
  selector: string
  style: CSSStyleDeclaration
  /** The cascade layer it is in, or null outside of any, where rules win over all layers. */
  layer: string | null
  /** Greater wins. */
  weight: readonly [layer: number, specificity: number, order: number]
}

/** How specific a selector is, near enough to order an app's rules: ids, then classes, then tags. */
export function specificity(selector: string): number {
  const plain = selector.replace(/:where\((?:[^()]|\([^()]*\))*\)/g, '').replace(/\\./g, 'x')
  const count = (pattern: RegExp) => plain.match(pattern)?.length ?? 0
  const classes = count(/\.[\w-]+|\[[^\]]*\]|(?<!:):(?!not|is|has)[\w-]+/g)
  return count(/#[\w-]+/g) * 10_000 + classes * 100 + count(/(?:^|[\s>+~(])[a-z][\w-]*/gi)
}

const matchesNow = (rule: CSSRule, view: Window) => {
  const { conditionText } = rule as CSSRule & { conditionText?: string }
  return rule instanceof (view as Window & typeof globalThis).CSSMediaRule && conditionText
    ? view.matchMedia(conditionText).matches
    : true
}

/** Every rule of a page that applies in its window, in the order it is written. */
export function rulesOf(page: Document): CascadedRule[] {
  const view = page.defaultView
  if (!view) return []
  const layers: string[] = []
  const layerAt = (name: string) => {
    if (!layers.includes(name)) layers.push(name)
    return layers.indexOf(name)
  }
  const rules: CascadedRule[] = []
  const read = (list: CSSRuleList, layer: string | null) => {
    for (const rule of list) {
      if ('nameList' in rule) for (const name of rule.nameList as string[]) layerAt(name)
      else if ('selectorText' in rule) {
        const { selectorText: selector, style } = rule as CSSStyleRule
        const at = layer === null ? Number.MAX_SAFE_INTEGER : layerAt(layer)
        rules.push({ selector, style, layer, weight: [at, specificity(selector), rules.length] })
      } else if ('cssRules' in rule && !('findRule' in rule) && matchesNow(rule, view)) {
        const own = 'name' in rule ? String(rule.name) : null
        const inner = own ? (layer ? `${layer}.${own}` : own) : layer
        read(rule.cssRules as CSSRuleList, inner)
      }
    }
  }
  for (const sheet of page.styleSheets) read(sheet.cssRules, null)
  return rules
}

const isHeavier = (one: CascadedRule, other: CascadedRule) => {
  const at = one.weight.findIndex((value, index) => value !== other.weight[index])
  return at !== -1 && one.weight[at] > other.weight[at]
}

/** The rule that wins among some. */
export const winner = (rules: readonly CascadedRule[]) =>
  rules.reduce<CascadedRule | null>(
    (best, rule) => (best === null || isHeavier(rule, best) ? rule : best),
    null
  )

const SIDES: Readonly<Record<string, string>> = {
  'block-start': 'top',
  'block-end': 'bottom',
  'inline-start': 'left',
  'inline-end': 'right'
}

/** A property by the side it is on in text that runs from left to right. */
export function physical(name: string): string {
  if (name === 'inline-size') return 'width'
  if (name === 'block-size') return 'height'
  return name
    .replace(/(block|inline)-(start|end)/, (side) => SIDES[side] ?? side)
    .replace(/^border-(start|end)-(start|end)-radius$/, (_, block: string, inline: string) => {
      const vertical = block === 'start' ? 'top' : 'bottom'
      return `border-${vertical}-${inline === 'start' ? 'left' : 'right'}-radius`
    })
}

/**
 * What a style says, each side by itself, by property. A side set together with others through a
 * variable, as `border-radius: var(--radius)` does, is there with no value.
 */
export function longhands(style: CSSStyleDeclaration): Map<string, string> {
  const said = new Map<string, string>()
  for (const name of style) said.set(physical(name), style.getPropertyValue(name))
  return said
}
