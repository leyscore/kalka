import { attributeWords } from '#dom-css/export/markup-text'
import { SIDES } from '#dom-css/sides'
import type { DesignStyleDeclaration } from '#dom-css/types'
import { twirl } from 'twirlwind'

/** An address with no space and no quote in it, which would end the class it is in. */
function address(url: string): string {
  const inside = /^url\(\s*(["']?)([\s\S]*)\1\s*\)$/i.exec(url)?.[2] ?? ''
  const plainURL = inside.replaceAll(' ', '%20').replaceAll('"', '%22').replaceAll("'", '%27')
  return `url('${plainURL}')`
}

/** A value as it goes in square brackets, where a space is `_`. */
export function bracketed(value: string): string {
  // Addresses keep their underscores, which Tailwind leaves alone in `url()`.
  return value
    .split(/(url\((?:"[^"]*"|'[^']*'|[^)]*)\))/i)
    .map((piece, at) => {
      if (at % 2 === 1) return address(piece)
      // A class with double quotes in it can go in no attribute as it is.
      const quoted = piece.includes("'") ? piece : piece.replaceAll('"', "'")
      return quoted.replaceAll('_', '\\_').replaceAll(/\s+/g, '_')
    })
    .join('')
}

export const asWritten = (property: string, value: string) => `[${property}:${bracketed(value)}]`

/** Properties twirlwind has a name for that Tailwind has not. */
const UNNAMED =
  /^(?:word-spacing|translate|font-feature-settings|stroke-(?:dash|line).+|paint-order|image-rendering|scrollbar-(?:color|gutter)|border-spacing|transition|column-rule.*|border-(?:top|right|bottom|left)-style)$/

const LENGTH = /^(-?(?:\d+\.?\d*|\.\d+))(px|rem)?$/

/** The utilities of widths and offsets, which count in pixels rather than in steps of spacing. */
const LINES: Readonly<Record<string, string>> = {
  'outline-offset': 'outline-offset',
  'outline-width': 'outline',
  'border-width': 'border',
  ...Object.fromEntries(SIDES.map((side) => [`border-${side}-width`, `border-${side[0]}`]))
}

/** The pixels of a line that have a name in every version of Tailwind. */
const LINE_PIXELS: ReadonlySet<number> = new Set([0, 1, 2, 4, 8])

/** The pixels of `text-xs` to `text-9xl`. */
const TEXT_PIXELS: ReadonlySet<number> = new Set([
  12, 14, 16, 18, 20, 24, 30, 36, 48, 60, 72, 96, 128
])

/** What a variable holds, where its utility would take it for a color or a weight. */
const HINTS: Readonly<Record<string, readonly [prefix: string, hint: string]>> = {
  'font-size': ['text', 'length'],
  'font-family': ['font', 'family-name'],
  'stroke-width': ['stroke', 'length'],
  'background-image': ['bg', 'image'],
  ...Object.fromEntries(
    Object.entries(LINES)
      .filter(([property]) => property.endsWith('-width'))
      .map(([property, prefix]) => [property, [prefix, 'length'] as const])
  )
}

/** The pixels of a length whose size no element changes. */
function pixels(value: string): number | null {
  const [, number, unit] = LENGTH.exec(value) ?? []
  if (!number || (!unit && Number(number) !== 0)) return null
  return Number(number) * (unit === 'rem' ? 16 : 1)
}

/** The utility of a declaration that twirlwind gives a name Tailwind does not know or reads otherwise. */
export function correctedUtility(property: string, value: string): string | null {
  if (UNNAMED.test(property)) return asWritten(property, value)
  if (property === 'font-weight' && /^(?:lighter|bolder)$/.test(value))
    return asWritten(property, value)
  if (property === 'line-height' && value === 'normal') return 'leading-[normal]'
  if (value.startsWith('var(') && property in HINTS) {
    const [prefix, hint] = HINTS[property]
    return `${prefix}-[${hint}:${bracketed(value)}]`
  }
  const size = pixels(value)
  if (size === null) return null
  if (property === 'letter-spacing') return `tracking-[${value}]`
  if (property === 'font-size')
    return TEXT_PIXELS.has(size) ? null : `text-[${size === 0 ? '0px' : value}]`
  if (property in LINES) {
    if (property.startsWith('border') && size === 1) return LINES[property]
    return LINE_PIXELS.has(size) ? null : `${LINES[property]}-[${value}]`
  }
  return null
}

const LINE = /^(\S+) (solid|dashed|dotted|double|groove|ridge|inset|outset) (\S.*)$/

/** Lines apart in their longhands, which have a utility each; a solid side needs no style. */
function longhands(style: DesignStyleDeclaration): [property: string, value: string][] {
  const styled = 'border' in style || 'border-style' in style
  return Object.entries(style).flatMap(([property, value]): [string, string][] => {
    const widths = property === 'border-width' ? value.split(' ') : []
    if (widths.length > 1 && widths.every((width) => pixels(width) !== null)) {
      const [top, right = top, bottom = top, left = right] = widths
      return SIDES.map((side, at) => [`border-${side}-width`, [top, right, bottom, left][at]])
    }
    const line = /^(?:outline|border(-(?:top|right|bottom|left))?)$/.exec(property)
    const [, width, dash, color] = (line && LINE.exec(value)) ?? []
    if (!line || !width || pixels(width) === null) return [[property, value]]
    const implied = Boolean(line[1]) && dash === 'solid' && !styled
    return [
      [`${property}-width`, width],
      ...(implied ? [] : [[`${property}-style`, dash] satisfies [string, string]]),
      [`${property}-color`, color]
    ]
  })
}

/** The Tailwind utilities that draw a style. */
export function styleUtilities(
  style: DesignStyleDeclaration,
  themeVariables: readonly string[] = []
): string[] {
  const theme = { variables: themeVariables }
  const named: string[] = []
  const corrected: string[] = []
  for (const [property, value] of longhands(style)) {
    if (value === '') continue
    const declaration = `${property}: ${value}`
    // A variable of the theme can have a utility of its own.
    const own = /^var\((--[\w-]+)\)$/.exec(value)?.[1]
    const themed =
      own && themeVariables.includes(own) && !twirl(declaration, { theme }).includes(own)
    const utility = correctedUtility(property, value)
    if (utility && !themed) corrected.push(utility)
    else named.push(declaration)
  }
  return [
    ...(named.length > 0 ? attributeWords(twirl(named.join('; '), { theme })) : []),
    ...corrected
  ]
}
