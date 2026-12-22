import { parse } from '@acemir/cssom'

import type { DesignStyleDeclaration } from '../types'

/** Reads a `style` attribute with the CSS object model, which drops what is not valid. */
export function parseStyleAttribute(
  written: string | undefined
): DesignStyleDeclaration | undefined {
  if (!written) return undefined
  const rule = parse(`*{${written}}`).cssRules.at(0)
  if (!rule || !('style' in rule)) return undefined
  const { style: declared } = rule as CSSStyleRule
  const style: DesignStyleDeclaration = {}
  for (const property of Array.from(declared)) {
    const value = declared.getPropertyValue(property)
    if (value) style[property] = value
  }
  return Object.keys(style).length > 0 ? style : undefined
}
