import { clampChroma, converter } from 'culori'
import * as v from 'valibot'

import { normalizeColor } from '../color/normalize'
import type { Color } from '../primitives'

/**
 * Live tweaks: a handful of sliders that restyle a whole artboard at once. Each slider drives
 * variables of the artboard's own collection, one per distinct value it found (every 24px gap
 * is bound to `Spacing/24`), so a slider position is written into those variables and the canvas
 * follows through their CSS custom properties. The definition lives on that collection, in its
 * Kalka plugin data, so it is saved, copied and undone with the variables it drives.
 */
export const TWEAK_KINDS = [
  'spacing',
  'radius',
  'headings',
  'text',
  'font',
  'contrast',
  'shadow',
  'color',
  'accent',
  'dark'
] as const
export type TweakKind = (typeof TWEAK_KINDS)[number]

/**
 * How a tweak is set: a slider for an amount, color swatches, an on/off switch, or a list of
 * choices. Swatches, switches and choices hold the index of what is picked, 0 being the design's
 * own look.
 */
export type TweakControlType = 'range' | 'swatches' | 'toggle' | 'choice'

export const TWEAK_CONTROL_TYPES: Readonly<Record<TweakKind, TweakControlType>> = {
  spacing: 'range',
  radius: 'range',
  headings: 'range',
  text: 'range',
  font: 'choice',
  contrast: 'range',
  shadow: 'range',
  color: 'swatches',
  accent: 'range',
  dark: 'toggle'
}

/** The accent colors the swatches offer after the design's own, as hex. */
export const TWEAK_SWATCHES = [
  '#2f5bea',
  '#7c3aed',
  '#e93d82',
  '#e5484d',
  '#f76b15',
  '#30a46c',
  '#27272a'
] as const

/** A font pairing the font choice offers: one family for headings, one for body text. */
export interface TweakFont {
  headings: string
  text: string
}

/** The pairings after the design's own fonts, all free on Google Fonts. */
export const TWEAK_FONTS: readonly TweakFont[] = [
  { headings: 'Inter', text: 'Inter' },
  { headings: 'Fraunces', text: 'Inter' },
  { headings: 'Space Grotesk', text: 'Space Grotesk' },
  { headings: 'Playfair Display', text: 'Lora' },
  { headings: 'JetBrains Mono', text: 'Inter' }
]

/**
 * Tweaks that share variables: dark mode turns the same grey text variables contrast pushes, and
 * the color swatches set the same variables the accent turns. A shared variable takes each of its
 * tweaks in this order, so the accent turns the swatch's color and contrast works in dark mode.
 */
export const TWEAK_APPLY_ORDER: readonly TweakKind[] = ['dark', 'contrast', 'color', 'accent']

export interface TweakRange {
  min: number
  max: number
  step: number
  /** The position that leaves every value as it was found. */
  neutral: number
}

/** Each slider's range: a factor for sizes and contrast, a hue turn in degrees for the accent. */
export const TWEAK_RANGES: Readonly<Record<TweakKind, TweakRange>> = {
  spacing: { min: 0.5, max: 2, step: 0.05, neutral: 1 },
  radius: { min: 0, max: 3, step: 0.05, neutral: 1 },
  headings: { min: 0.6, max: 1.6, step: 0.02, neutral: 1 },
  text: { min: 0.8, max: 1.3, step: 0.02, neutral: 1 },
  contrast: { min: 0.4, max: 1.6, step: 0.02, neutral: 1 },
  shadow: { min: 0, max: 3, step: 0.05, neutral: 1 },
  accent: { min: -180, max: 180, step: 1, neutral: 0 },
  font: { min: 0, max: TWEAK_FONTS.length, step: 1, neutral: 0 },
  color: { min: 0, max: TWEAK_SWATCHES.length, step: 1, neutral: 0 },
  dark: { min: 0, max: 1, step: 1, neutral: 0 }
}

/** Kinds that drive colors and kinds that drive font families; the others drive lengths. */
export const COLOR_TWEAK_KINDS: ReadonlySet<TweakKind> = new Set([
  'contrast',
  'accent',
  'color',
  'dark'
])
export const STRING_TWEAK_KINDS: ReadonlySet<TweakKind> = new Set(['font'])

export type TweakValue = number | Color | string

/** One variable a tweak drives and the value it held when the tweak was neutral. */
export interface TweakTarget {
  variableId: string
  base: TweakValue
  /** For the font choice: whether the variable holds the headings' family or the body's. */
  role?: 'headings' | 'text'
}

export interface TweakControl {
  kind: TweakKind
  /** The slider's position. */
  value: number
  targets: TweakTarget[]
  /** Left out of the panel by the person; its variables are back at their base. */
  hidden?: boolean
  /** For the color swatches: the design's main accent, which takes a swatch's exact color. */
  anchor?: Color
}

/** A saved set of slider positions. */
export interface TweakPreset {
  id: string
  name: string
  values: Partial<Record<TweakKind, number>>
  /** Offered to the client on the shared prototype link. */
  shared?: boolean
}

export interface Tweaks {
  /** The artboard whose layers the variables are bound on. */
  artboardId: string
  controls: TweakControl[]
  presets: TweakPreset[]
}

const finite = v.pipe(v.number(), v.finite())
const unit = v.pipe(finite, v.minValue(0), v.maxValue(1))
const colorSchema = v.object({ r: unit, g: unit, b: unit, a: unit })

const tweakTarget = v.object({
  variableId: v.pipe(v.string(), v.nonEmpty()),
  base: v.union([finite, colorSchema, v.pipe(v.string(), v.maxLength(200))]),
  role: v.optional(v.picklist(['headings', 'text']))
})

const tweakControl = v.object({
  kind: v.picklist(TWEAK_KINDS),
  value: finite,
  targets: v.array(tweakTarget),
  hidden: v.optional(v.boolean()),
  anchor: v.optional(colorSchema)
})

const tweakPreset = v.object({
  id: v.pipe(v.string(), v.nonEmpty(), v.maxLength(64)),
  name: v.pipe(v.string(), v.maxLength(120)),
  values: v.record(v.picklist(TWEAK_KINDS), finite),
  shared: v.optional(v.boolean())
})

/** Stored tweaks, from a file: a malformed control or preset is dropped, and a kind kept once. */
export const tweaksSchema: v.GenericSchema<unknown, Tweaks> = v.pipe(
  v.object({
    artboardId: v.pipe(v.string(), v.nonEmpty()),
    controls: v.array(v.unknown()),
    presets: v.optional(v.array(v.unknown()), [])
  }),
  v.transform(({ artboardId, controls, presets }) => {
    const kept: TweakControl[] = []
    for (const item of controls) {
      const parsed = v.safeParse(tweakControl, item)
      if (parsed.success && !kept.some((known) => known.kind === parsed.output.kind)) {
        kept.push(parsed.output)
      }
    }
    const savedPresets: TweakPreset[] = []
    for (const item of presets) {
      const parsed = v.safeParse(tweakPreset, item)
      if (parsed.success) savedPresets.push(parsed.output)
    }
    return { artboardId, controls: kept, presets: savedPresets }
  })
)

/** A slider position kept inside its range. */
export function clampTweakValue(kind: TweakKind, value: number): number {
  const { min, max, neutral } = TWEAK_RANGES[kind]
  if (!Number.isFinite(value)) return neutral
  return Math.min(max, Math.max(min, value))
}

const toOklch = converter('oklch')
const toRGB = converter('rgb')
const clampToRGB = (color: Parameters<typeof clampChroma>[0]) => clampChroma(color, 'oklch', 'rgb')

function round(value: number, precision: number): number {
  const factor = 10 ** precision
  return Math.round(value * factor) / factor
}

function shiftColor(
  base: Color,
  change: (lch: { l: number; c: number; h: number }) => { l: number; c: number; h: number }
) {
  const oklch = toOklch({ mode: 'rgb', r: base.r, g: base.g, b: base.b, alpha: base.a })
  const { l, c, h } = change({ l: oklch.l, c: oklch.c, h: oklch.h ?? 0 })
  const moved = clampToRGB({
    mode: 'oklch',
    l: Math.min(1, Math.max(0, l)),
    c: Math.max(0, c),
    h: ((h % 360) + 360) % 360,
    alpha: base.a
  })
  const rgb = toRGB(moved)
  return normalizeColor({ r: rgb.r, g: rgb.g, b: rgb.b, a: base.a })
}

/** A swatch's hex as a color. */
function swatchRGB(hex: string): Color {
  const { r, g, b } = toRGB(hex) ?? { r: 0, g: 0, b: 0 }
  return { r, g, b, a: 1 }
}

/** A color's OKLCH lightness, chroma and hue, a grey's hue as 0. */
export function tweakColorLCH(color: Color): { l: number; c: number; h: number } {
  const value = toOklch({ mode: 'rgb', r: color.r, g: color.g, b: color.b })
  return { l: value.l, c: value.c, h: value.h ?? 0 }
}

/**
 * Moves a color of the accent's family to a swatch: the main accent becomes the swatch exactly,
 * and its tints and shades keep their distance to it, a pale badge staying pale.
 */
function towardSwatch(base: Color, anchor: Color | undefined, swatch: Color): Color {
  if (!anchor) return { ...swatch, a: base.a }
  const from = tweakColorLCH(anchor)
  const to = tweakColorLCH(swatch)
  return shiftColor(base, ({ l, c, h }) => {
    const weight = from.c > 0 ? Math.min(1, c / from.c) : 1
    return {
      l: l + (to.l - from.l) * weight,
      c: from.c > 0 ? (c * to.c) / from.c : to.c,
      h: h + (to.h - from.h)
    }
  })
}

/**
 * Dark mode's lightness: white turns to a deep grey rather than black, dark text turns light, and
 * the curve keeps muted greys readable on the dark page.
 */
function darkLightness(l: number): number {
  return 0.14 + 0.84 * Math.max(0, 1 - l) ** 0.7
}

/** What a tweak needs besides its value: the swatches' anchor, the font role. */
export interface TweakContext {
  anchor?: Color
  role?: 'headings' | 'text'
}

/**
 * The value a target takes at a tweak's position. Lengths scale with the factor; contrast pushes
 * a color's lightness away from mid grey; the accent turns its hue; a swatch recolors the accent;
 * dark mode flips greys from light to dark; a font choice names its family. At the neutral
 * position every target gets its base back exactly.
 */
export function tweakTargetValue(
  kind: TweakKind,
  base: TweakValue,
  value: number,
  context: TweakContext = {}
): TweakValue {
  const neutral = TWEAK_RANGES[kind].neutral
  if (value === neutral) return typeof base === 'object' ? { ...base } : base
  if (typeof base === 'string') {
    const font = TWEAK_FONTS.at(Math.round(value) - 1)
    return font ? font[context.role ?? 'text'] : base
  }
  if (typeof base === 'number') {
    const scaled = Math.max(0, base * value)
    // Type sizes take half pixels; other lengths a hundredth.
    return kind === 'headings' || kind === 'text' ? round(scaled * 2, 0) / 2 : round(scaled, 2)
  }
  if (kind === 'contrast')
    return shiftColor(base, ({ l, c, h }) => ({ l: 0.5 + (l - 0.5) * value, c, h }))
  if (kind === 'accent') return shiftColor(base, ({ l, c, h }) => ({ l, c, h: h + value }))
  if (kind === 'dark') return shiftColor(base, ({ l, c, h }) => ({ l: darkLightness(l), c, h }))
  if (kind === 'color') {
    const swatch = TWEAK_SWATCHES.at(Math.round(value) - 1)
    return swatch ? towardSwatch(base, context.anchor, swatchRGB(swatch)) : { ...base }
  }
  return { ...base }
}

/** The hex color a swatch shows; 0 is the design's own accent. */
export function tweakSwatchColor(index: number, anchor?: Color): Color | undefined {
  if (index === 0) return anchor
  const swatch = TWEAK_SWATCHES.at(index - 1)
  return swatch ? swatchRGB(swatch) : undefined
}

/**
 * What a variable shows under every tweak that drives it, taken in `TWEAK_APPLY_ORDER`: its base,
 * turned by each tweak at that tweak's position.
 */
export function composedTweakValue(
  controls: readonly TweakControl[],
  variableId: string
): TweakValue | undefined {
  const owners = controls.filter((control) =>
    control.targets.some((target) => target.variableId === variableId)
  )
  const first = owners[0]?.targets.find((target) => target.variableId === variableId)
  if (!first) return undefined
  const rank = (kind: TweakKind) => {
    const index = TWEAK_APPLY_ORDER.indexOf(kind)
    return index === -1 ? -1 : index
  }
  let value: TweakValue = typeof first.base === 'object' ? { ...first.base } : first.base
  for (const control of [...owners].sort((a, b) => rank(a.kind) - rank(b.kind))) {
    const target = control.targets.find((candidate) => candidate.variableId === variableId)
    const position = control.hidden ? TWEAK_RANGES[control.kind].neutral : control.value
    value = tweakTargetValue(control.kind, value, position, {
      anchor: control.anchor,
      role: target?.role
    })
  }
  return value
}
