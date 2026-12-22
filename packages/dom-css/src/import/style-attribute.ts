import { parse, type CSSStyleDeclarationLike } from '@acemir/cssom'

import type { DesignStyleDeclaration } from '../types'

/** Reads a `style` attribute with the CSS object model, which drops what is not valid. */
export function parseStyleAttribute(
  written: string | undefined
): DesignStyleDeclaration | undefined {
  if (!written) return undefined
  const [rule] = parse(`*{${written}}`).cssRules
  if (typeof rule !== 'object' || rule === null || !('style' in rule)) return undefined
  const declared = rule.style as CSSStyleDeclarationLike
  const style: DesignStyleDeclaration = {}
  for (const property of Array.from(declared)) {
    const value = declared.getPropertyValue(property)
    if (value) style[property] = value
  }
  return Object.keys(style).length > 0 ? style : undefined
}
