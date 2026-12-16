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
  'contrast',
  'shadow',
  'accent'
] as const
export type TweakKind = (typeof TWEAK_KINDS)[number]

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
  accent: { min: -180, max: 180, step: 1, neutral: 0 }
}

/** Kinds that drive colors; the others drive lengths. */
export const COLOR_TWEAK_KINDS: ReadonlySet<TweakKind> = new Set(['contrast', 'accent'])

/** One variable a slider drives and the value it held when the slider was neutral. */
export interface TweakTarget {
  variableId: string
  base: number | Color
}

export interface TweakControl {
  kind: TweakKind
  /** The slider's position. */
  value: number
  targets: TweakTarget[]
  /** Left out of the panel by the person; its variables are back at their base. */
  hidden?: boolean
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
  base: v.union([finite, colorSchema])
})

const tweakControl = v.object({
  kind: v.picklist(TWEAK_KINDS),
  value: finite,
  targets: v.array(tweakTarget),
  hidden: v.optional(v.boolean())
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

function shiftColor(base: Color, change: (l: number, h: number) => { l: number; h: number }) {
  const oklch = toOklch({ mode: 'rgb', r: base.r, g: base.g, b: base.b, alpha: base.a })
  const { l, h } = change(oklch.l, oklch.h ?? 0)
  const moved = clampToRGB({
    mode: 'oklch',
    l: Math.min(1, Math.max(0, l)),
    c: oklch.c,
    h: ((h % 360) + 360) % 360,
    alpha: base.a
  })
  const rgb = toRGB(moved)
  return normalizeColor({ r: rgb.r, g: rgb.g, b: rgb.b, a: base.a })
}

/**
 * The value a target takes at a slider position. Lengths scale with the factor; contrast pushes
 * a color's lightness away from mid grey; the accent turns its hue. At the neutral position every
 * target gets its base back exactly.
 */
export function tweakTargetValue(
  kind: TweakKind,
  base: number | Color,
  value: number
): number | Color {
  const neutral = TWEAK_RANGES[kind].neutral
  if (value === neutral) return typeof base === 'number' ? base : { ...base }
  if (typeof base === 'number') {
    const scaled = Math.max(0, base * value)
    // Type sizes take half pixels; other lengths a hundredth.
    return kind === 'headings' || kind === 'text' ? round(scaled * 2, 0) / 2 : round(scaled, 2)
  }
  if (kind === 'contrast') return shiftColor(base, (l, h) => ({ l: 0.5 + (l - 0.5) * value, h }))
  if (kind === 'accent') return shiftColor(base, (l, h) => ({ l, h: h + value }))
  return { ...base }
}
