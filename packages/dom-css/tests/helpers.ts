import { parse, type CSSStyleDeclarationLike } from '@acemir/cssom'

interface Rule {
  selectorText?: string
  style?: CSSStyleDeclarationLike
  cssRules?: ArrayLike<Rule>
}

/** The declarations of each selector in a stylesheet, whatever media query it is in. */
export function cssRules(css: string): Map<string, Record<string, string>> {
  const found = new Map<string, Record<string, string>>()
  const pending: Rule[] = Array.from<Rule>(parse(css).cssRules)
  for (const { selectorText, style, cssRules: nested } of pending) {
    if (nested) pending.push(...Array.from(nested))
    if (!selectorText || !style) continue
    const names = Array.from(style)
    found.set(
      selectorText,
      Object.fromEntries(names.map((name) => [name, style.getPropertyValue(name)]))
    )
  }
  return found
}
