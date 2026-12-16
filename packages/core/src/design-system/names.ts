import { converter } from 'culori'

import type { Color } from '@kalka/scene-graph'

const toOklch = converter('oklch')

/**
 * Below this chroma a color reads as a gray. Darker grays carry more of a tint (Tailwind's
 * `gray-700` is bluish) and still read as gray, so the bound grows as the color darkens.
 */
function neutralChroma(lightness: number): number {
  return 0.012 + 0.05 * (1 - lightness)
}

const HUE_FAMILIES: ReadonlyArray<readonly [number, string]> = [
  [20, 'Red'],
  [45, 'Orange'],
  [80, 'Amber'],
  [105, 'Yellow'],
  [130, 'Lime'],
  [160, 'Green'],
  [185, 'Teal'],
  [215, 'Cyan'],
  [255, 'Blue'],
  [280, 'Indigo'],
  [300, 'Violet'],
  [320, 'Purple'],
  [350, 'Pink'],
  [360, 'Red']
]

/**
 * The lightness each step of a 50–950 palette sits at, lightest first, measured on Tailwind's
 * palettes: grays spread wider at the dark end than hues do.
 */
type Steps = ReadonlyArray<readonly [number, number]>
const HUE_STEPS: Steps = [
  [50, 0.97],
  [100, 0.935],
  [200, 0.88],
  [300, 0.8],
  [400, 0.7],
  [500, 0.615],
  [600, 0.53],
  [700, 0.47],
  [800, 0.405],
  [900, 0.36],
  [950, 0.27]
]
const GRAY_STEPS: Steps = [
  [50, 0.985],
  [100, 0.967],
  [200, 0.928],
  [300, 0.872],
  [400, 0.707],
  [500, 0.551],
  [600, 0.446],
  [700, 0.373],
  [800, 0.278],
  [900, 0.21],
  [950, 0.13]
]

export interface ColorName {
  /** The family, such as `Gray` or `Blue`. */
  family: string
  /** The palette step, such as `600`; `null` for white and black. */
  step: number | null
}

function family(hue: number): string {
  const wrapped = ((hue % 360) + 360) % 360
  return HUE_FAMILIES.find(([limit]) => wrapped < limit)?.[1] ?? 'Red'
}

/** The steps of a palette, nearest to a lightness first. */
function stepsByDistance(lightness: number, steps: Steps): number[] {
  return steps
    .toSorted((a, b) => Math.abs(a[1] - lightness) - Math.abs(b[1] - lightness))
    .map(([step]) => step)
}

/**
 * Cool grays such as Tailwind's slate carry a blue tint that is too strong for a gray and too
 * weak for a blue: they are named as a gray family of their own.
 */
function isSlate(lightness: number, chroma: number, hue: number): boolean {
  return chroma < 0.05 && lightness < 0.9 && hue >= 220 && hue < 290
}

interface ColorFamily {
  family: string
  steps: Steps | null
  lightness: number
}

function colorFamily(color: Color): ColorFamily {
  const lch = toOklch({ mode: 'rgb', r: color.r, g: color.g, b: color.b })
  const lightness = lch.l
  const neutral = lch.c < neutralChroma(lightness) || lch.h === undefined
  if (neutral && lightness > 0.995) return { family: 'White', steps: null, lightness }
  if (neutral && lightness < 0.08) return { family: 'Black', steps: null, lightness }
  if (neutral) return { family: 'Gray', steps: GRAY_STEPS, lightness }
  const hue = lch.h ?? 0
  if (isSlate(lightness, lch.c, hue)) return { family: 'Slate', steps: GRAY_STEPS, lightness }
  return { family: family(hue), steps: HUE_STEPS, lightness }
}

/**
 * A color named as palettes name them: a hue family and a 50–950 step, `Blue/600`, or `White`
 * and `Black` at the ends of the grays.
 */
export function nameColor(color: Color): ColorName {
  const { family: name, steps, lightness } = colorFamily(color)
  return { family: name, step: steps ? stepsByDistance(lightness, steps)[0] : null }
}

/**
 * Names a palette, most used color first: two colors that would share a name take the nearest
 * free step of their family, so `#4F46E5` and a darker indigo read `Indigo/600` and `Indigo/700`.
 * Within a family the steps then follow lightness, so a lighter gray never gets a darker step.
 */
export function nameColors(colors: readonly Color[]): ColorName[] {
  const taken = new Set<string>()
  const families = colors.map(colorFamily)
  const names = families.map(({ family: name, steps, lightness }) => {
    const candidates = steps ? stepsByDistance(lightness, steps) : [null]
    const step = candidates.find((value) => !taken.has(`${name}/${value}`)) ?? candidates[0]
    taken.add(`${name}/${step}`)
    return { family: name, step }
  })
  const members = new Map<string, number[]>()
  names.forEach((name, index) => {
    if (name.step === null) return
    members.set(name.family, [...(members.get(name.family) ?? []), index])
  })
  for (const indices of members.values()) {
    const steps = indices.map((index) => names[index].step).toSorted((a, b) => (a ?? 0) - (b ?? 0))
    const lightestFirst = indices.toSorted((a, b) => families[b].lightness - families[a].lightness)
    lightestFirst.forEach((index, order) => {
      names[index].step = steps[order]
    })
  }
  return names
}

/** The text of a color name: `Blue/600`, or `White`. */
export function colorNameText(name: ColorName): string {
  return name.step === null ? name.family : `${name.family}/${name.step}`
}

/** T-shirt sizes outward from a middle value: `sm`, `xs`, `2xs` below, `lg`, `xl`, `2xl` above. */
export function sizeNamesAround(count: number, middle: number): string[] {
  return Array.from({ length: count }, (_, index) => {
    const offset = index - middle
    if (offset === 0) return 'base'
    if (offset === -1) return 'sm'
    if (offset === -2) return 'xs'
    if (offset < -2) return `${-offset - 1}xs`
    if (offset === 1) return 'lg'
    if (offset === 2) return 'xl'
    return `${offset - 1}xl`
  })
}

/** Radii from smallest up: `sm`, `md`, `lg`, then `xl`, `2xl`. */
export function radiusNames(count: number): string[] {
  const names = ['sm', 'md', 'lg', 'xl']
  return Array.from({ length: count }, (_, index) =>
    index < names.length ? names[index] : `${index - names.length + 2}xl`
  )
}

/**
 * Makes names unique in the order given: a repeated name gets the next free number,
 * `Blue/600`, `Blue/600 2`.
 */
export function uniqueNames(names: readonly string[]): string[] {
  const used = new Set<string>()
  return names.map((name) => {
    let candidate = name
    for (let index = 2; used.has(candidate); index++) candidate = `${name} ${index}`
    used.add(candidate)
    return candidate
  })
}
