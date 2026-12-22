import type { DesignStyleDeclaration } from '#dom-css/types'

/** Which of a page's style rules apply to an element, and in what order the cascade reads them. */

/** Marks a stylesheet that measuring brings to the page, which is not its author's. */
export const MEASURING_SHEET = 'data-kalka-at-rest'

/** A stylesheet's rules; none for one from another origin, whose result is still computed. */
function readableRules(sheet: CSSStyleSheet): CSSRuleList | null {
  try {
    return sheet.cssRules
  } catch {
    return null
  }
}

/** The page's style rules that apply in its window, in the order the cascade reads them. */
export function activeStyleRules(
  root: Document | ShadowRoot,
  view: Window & typeof globalThis
): CSSStyleRule[] {
  const rules: CSSStyleRule[] = []
  const collect = (list: CSSRuleList) => {
    for (const rule of Array.from(list)) {
      if (rule instanceof view.CSSStyleRule) rules.push(rule)
      else if (rule instanceof view.CSSMediaRule) {
        if (view.matchMedia(rule.conditionText).matches) collect(rule.cssRules)
      } else if (rule instanceof view.CSSSupportsRule) {
        if (view.CSS.supports(rule.conditionText)) collect(rule.cssRules)
      }
    }
  }
  for (const sheet of Array.from(root.styleSheets)) {
    const owner = sheet.ownerNode
    if (owner instanceof view.Element && owner.hasAttribute(MEASURING_SHEET)) continue
    const sheetRules = readableRules(sheet)
    if (sheetRules) collect(sheetRules)
  }
  return rules
}

/** The selectors of a list, split at the commas outside parentheses and brackets. */
export function selectorsOf(list: string): string[] {
  const selectors: string[] = []
  let depth = 0
  let start = 0
  for (let index = 0; index < list.length; index++) {
    const character = list[index]
    if (character === '(' || character === '[') depth++
    else if (character === ')' || character === ']') depth--
    else if (character === ',' && depth === 0) {
      selectors.push(list.slice(start, index).trim())
      start = index + 1
    }
  }
  selectors.push(list.slice(start).trim())
  return selectors
}

const ID = 1_000_000
const CLASS = 1_000
/** A functional pseudo-class with no other inside it. */
const FUNCTION = /:([\w-]+)\(([^()]*)\)/

/** How specific a selector is, as one number: ids, then classes, then element names. */
export function specificityOf(selector: string): number {
  let rest = selector.replace(/\\./g, '_')
  let total = 0
  const count = (pattern: RegExp, weight: number) => {
    rest = rest.replace(pattern, () => {
      total += weight
      return ' '
    })
  }
  count(/\[[^\]]*\]/g, CLASS)
  for (let match = FUNCTION.exec(rest); match; match = FUNCTION.exec(rest)) {
    const [whole, name = '', inside = ''] = match
    if (name === 'is' || name === 'not' || name === 'has')
      total += Math.max(...selectorsOf(inside).map(specificityOf))
    else if (name !== 'where') total += CLASS
    rest = rest.replace(whole, '')
  }
  count(/#[\w-]+/g, ID)
  count(/::[\w-]+/g, 1)
  count(/[.:][\w-]+/g, CLASS)
  count(/[a-z][\w-]*/gi, 1)
  return total
}

function matches(element: Element, selector: string): boolean {
  try {
    return element.matches(selector)
  } catch {
    return false
  }
}

const PSEUDO_ELEMENT = /::?(before|after)$/i

interface RuleSelector {
  /** What the element itself matches, without the pseudo-element. */
  own: string
  pseudo?: string
  specificity: number
}

/** The selectors of each rule, read once: a page tries every rule on every element. */
const readSelectors = new WeakMap<CSSStyleRule, RuleSelector[]>()

function ruleSelectors(rule: CSSStyleRule): RuleSelector[] {
  let selectors = readSelectors.get(rule)
  if (!selectors) {
    selectors = selectorsOf(rule.selectorText).map((selector) => {
      const styled = PSEUDO_ELEMENT.exec(selector)
      const own = styled ? selector.slice(0, styled.index) : selector
      return {
        // `.list > ::before` styles the pseudo-element of any child.
        own: own === '' || /[\s>+~]$/.test(own) ? `${own}*` : own,
        pseudo: styled?.[1]?.toLowerCase(),
        specificity: specificityOf(selector)
      }
    })
    readSelectors.set(rule, selectors)
  }
  return selectors
}

/** How specifically a rule styles an element, or the `pseudo` of it; null when it does not. */
function ruleSpecificity(rule: CSSStyleRule, element: Element, pseudo?: string): number | null {
  let highest: number | null = null
  for (const selector of ruleSelectors(rule))
    if (selector.pseudo === pseudo && matches(element, selector.own))
      highest = Math.max(highest ?? 0, selector.specificity)
  return highest
}

/** Motion is not part of a design at rest. */
const UNKEPT_RULE_PROPERTY = /^(animation|transition)(-|$)/

/**
 * What the page's stylesheets declare for an element, as its author wrote it: the import keeps
 * what a layer's fields cannot say, such as a tiled dot pattern or a mask. A value that uses a
 * variable is taken as computed, since the variable stays behind with the page. With `pseudo`,
 * what they declare for that pseudo-element of it.
 */
export function ruleDeclarations(
  element: Element,
  rules: readonly CSSStyleRule[],
  computed: CSSStyleDeclaration,
  pseudo?: 'before' | 'after'
): DesignStyleDeclaration {
  const applied: Array<{ rule: CSSStyleRule; specificity: number }> = []
  for (const rule of rules) {
    const specificity = ruleSpecificity(rule, element, pseudo)
    if (specificity !== null) applied.push({ rule, specificity })
  }
  applied.sort((a, b) => a.specificity - b.specificity)

  const declared: DesignStyleDeclaration = {}
  for (const priority of ['', 'important'])
    for (const { rule } of applied)
      for (const property of Array.from(rule.style)) {
        if (UNKEPT_RULE_PROPERTY.test(property)) continue
        if (rule.style.getPropertyPriority(property) !== priority) continue
        const written = rule.style.getPropertyValue(property)
        // A shorthand writes every longhand it leaves out as `initial`: it resets what an earlier
        // rule declared, as `background: none` takes back a background colour.
        if (written === 'initial') {
          Reflect.deleteProperty(declared, property)
          continue
        }
        // A variable is the page's value, read once substituted. The longhands of a shorthand
        // written with one (`background: var(--paper)`) read empty until then.
        const value =
          written === '' || written.includes('var(') ? computed.getPropertyValue(property) : written
        if (value) declared[property] = value
      }
  return declared
}
