import { dropSavedTextLayout } from '#fig/node-change/derived-text/data'
import { isEqual, isPlainObject } from 'es-toolkit/predicate'

import type { NodeChange } from '@kalka/kiwi/fig/codec'

/** Besides its characters, all that says where the glyphs of a text go. */
const SHAPING: ReadonlySet<string> = new Set<string>([
  'fontName',
  'fontSize',
  'fontVariations',
  'fontVariantCommonLigatures',
  'fontVariantContextualLigatures',
  'letterSpacing',
  'lineHeight',
  'styleIdForText',
  'textAlignHorizontal',
  'textAlignVertical',
  'textAutoResize',
  'textCase'
] satisfies (keyof NodeChange)[])

/** Forgets the layout saved for a text when a claim changes the text and brings no layout. */
export function invalidateInheritedTextData(
  text: NodeChange,
  claim: Record<string, unknown>
): void {
  if ('derivedTextData' in claim) return
  const reshapes = Object.entries(claim).some(([field, value]) => {
    const current: unknown = Reflect.get(text, field)
    if (field === 'textData') return changesPart(current, value)
    return SHAPING.has(field) && !isEqual(current, value)
  })
  if (reshapes) dropSavedTextLayout(text)
}

/** Whether a part of a value differs from the same part of another. */
function changesPart(whole: unknown, part: unknown): boolean {
  const current = isPlainObject(whole) ? whole : {}
  return Object.entries(part ?? {}).some(([field, value]) => !isEqual(current[field], value))
}
