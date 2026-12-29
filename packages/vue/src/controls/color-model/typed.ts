import { isEqual } from 'es-toolkit/predicate'

import { parseDisplayableColor } from '@kalka/scene-graph/color'
import type { Color } from '@kalka/scene-graph/primitives'

/**
 * The color a person typed over `current`: hex with or without `#`, a name, or any other CSS color.
 * A hex field shows no alpha, so the color keeps the one it has. Null when the text is no color,
 * the color there is, or one that cannot be seen, which would turn black without its alpha.
 */
export function readTypedColor(text: string, current: Color): Color | null {
  const typed = parseDisplayableColor(text.trim())
  if (!typed || typed.a <= 0) return null
  const color = { ...typed, a: current.a }
  return isEqual(color, current) ? null : color
}

/**
 * Takes the text out of a field that changed, and puts back what it showed. Vue writes the field
 * again only for a new color, so text that brings none would stay.
 */
export function takeTyped({ target }: Event, shown: string): string {
  if (!(target instanceof HTMLInputElement)) return ''
  const typed = target.value
  target.value = shown
  return typed
}
