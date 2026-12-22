import type { DesignStyleDeclaration } from '#dom-css/types'

/** Marks a stylesheet that measuring brings to the page, which is not its author's. */
export const MEASURING_SHEET = 'data-kalka-at-rest'

/** Motion is not part of a design at rest. */
const UNKEPT_RULE_PROPERTY = /^(animation|transition)(-|$)/

/** A stylesheet's rules; none for one from another origin, whose result is still computed. */
function readableRules(sheet: CSSStyleSheet): CSSRuleList | null {
  try {
    return sheet.cssRules
  } catch {
    return null
  }
}

/** The page's style rules that apply in its window, in the order the cascade reads them. */
export function activeStyleRules(root: Document | ShadowRoot, view: Window & typeof globalThis) {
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

/**
 * What the page's stylesheets declare for an element, as its author wrote it: the import keeps
 * what a layer's fields cannot say, such as a tiled dot pattern or a mask. A value that uses a
 * variable is taken as computed, since the variable stays behind with the page.
 */
export function ruleDeclarations(
  element: Element,
  rules: readonly CSSStyleRule[],
  computed: CSSStyleDeclaration
): DesignStyleDeclaration {
  const declared: DesignStyleDeclaration = {}
  for (const rule of rules) {
    let matches = false
    try {
      matches = element.matches(rule.selectorText)
    } catch {
      continue
    }
    if (!matches) continue
    for (const property of Array.from(rule.style)) {
      if (UNKEPT_RULE_PROPERTY.test(property)) continue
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
  }
  return declared
}
