import { clamp } from 'es-toolkit/math'

import { styleToWeight, type FontVariation } from '@kalka/scene-graph'

import { SfntFile } from './sfnt'

export function isVariableFont(data: ArrayBuffer): boolean {
  return new SfntFile(data).table('fvar') !== null
}

const comparable = (style: string) => style.toLowerCase().replaceAll(/\s+/g, '')

/**
 * Returns the axis coordinates a variable font needs to render `style`, preferring the named
 * instance with that name (for example SF Pro `Medium` is `wght` 510) and otherwise clamping the
 * style's weight to the `wght` axis. Returns `null` for static fonts.
 */
export function namedInstanceVariations(data: ArrayBuffer, style: string): FontVariation[] | null {
  const font = new SfntFile(data)
  const variations = font.variations()
  if (!variations) return null
  const { axes, instances } = variations
  const named = instances.find(
    ({ nameId }) => comparable(font.name(nameId) ?? '') === comparable(style)
  )
  if (named) return axes.map(({ tag }, index) => ({ axis: tag, value: named.values[index] }))
  const weight = axes.find(({ tag }) => tag === 'wght')
  return weight
    ? [{ axis: 'wght', value: clamp(styleToWeight(style), weight.min, weight.max) }]
    : []
}

/** What a font file says of itself: its family, and the weight and slant its faces have. */
export interface FontFileDescription {
  family: string
  /** A weight such as `700`, or a variable font's range, such as `100 900`. */
  weight: string
  style: 'normal' | 'italic'
}

/** The numbers of a font's names: the typographic ones first, as design tools list them. */
const FAMILY_NAMES = [16, 1]
const SUBFAMILY_NAMES = [17, 2]

/** Where the `OS/2` table keeps what is read of it. */
const OS2 = { weight: 4, selection: 62 }
const ITALIC_BIT = 1

/**
 * A TrueType or OpenType file's family, weight and slant, from its `name`, `OS/2` and `fvar`
 * tables: the typographic family when it names one, as design tools list it. Null for a file
 * that is not an uncompressed font, such as WOFF2.
 */
export function describeFontFile(data: ArrayBuffer): FontFileDescription | null {
  const font = new SfntFile(data)
  const named = (ids: number[]) =>
    ids.reduce<string | null>((name, id) => name ?? font.name(id), null)
  const family = named(FAMILY_NAMES)?.trim()
  if (!family) return null

  const subfamily = named(SUBFAMILY_NAMES) ?? ''
  const os2 = font.table('OS/2')
  const field = (offset: number) =>
    os2 && os2.byteLength >= offset + 2 ? os2.getUint16(offset) : 0
  const range = font.variations()?.axes.find(({ tag }) => tag === 'wght')
  const weightClass = field(OS2.weight)
  let weight = String(styleToWeight(subfamily))
  if (range) weight = `${Math.round(range.min)} ${Math.round(range.max)}`
  else if (weightClass >= 1 && weightClass <= 1000) weight = String(weightClass)
  const italic = /italic|oblique/i.test(subfamily) || (field(OS2.selection) & ITALIC_BIT) !== 0
  return { family, weight, style: italic ? 'italic' : 'normal' }
}
