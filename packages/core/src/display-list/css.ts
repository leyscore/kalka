import { tryParseColor } from '@kalka/scene-graph/color'

import type { DisplayColor, DisplayGradient, DisplayRadii, DisplayRect, DisplayStop } from './types'

/**
 * Splits a computed CSS value at `separator` outside parentheses and quotes, so
 * `rgb(0, 0, 0) 0px 4px` gives three parts by spaces and a gradient's arguments split by commas.
 */
export function splitTopLevel(value: string, separator: ',' | ' '): string[] {
  // Parts are sliced out of the value rather than built a character at a time: a background
  // that embeds an image as a data URL runs to megabytes, and was copied once per character.
  const parts: string[] = []
  let start = 0
  const push = (end: number) => {
    const part = value.slice(start, end).trim()
    if (part) parts.push(part)
  }
  let depth = 0
  let quote = ''
  for (let index = 0; index < value.length; index++) {
    const char = value[index]
    if (quote) {
      if (char === quote) quote = ''
    } else if (char === '"' || char === "'") quote = char
    else if (char === '(') depth++
    else if (char === ')') depth--
    else if (depth === 0 && char === separator) {
      push(index)
      start = index + 1
    }
  }
  push(value.length)
  return parts
}

/** A computed color; null for one that paints nothing or cannot be read. */
export function displayColor(value: string | undefined): DisplayColor | null {
  if (!value) return null
  const color = tryParseColor(value.trim())
  if (!color || !(color.a > 0)) return null
  return [color.r, color.g, color.b, color.a]
}

/** A computed length in pixels; null for anything else, such as a percentage. */
export function pixels(value: string | undefined): number | null {
  if (!value) return null
  const match = /^(-?\d*\.?\d+(?:e[+-]?\d+)?)px$/.exec(value.trim())
  return match ? Number(match[1]) : null
}

/** A computed length or percentage of `basis`, in pixels. */
export function lengthOf(value: string | undefined, basis: number): number | null {
  if (!value) return null
  const text = value.trim()
  const percent = /^(-?\d*\.?\d+)%$/.exec(text)
  if (percent) return (Number(percent[1]) / 100) * basis
  return pixels(text)
}

/**
 * A box's corner radii from its four computed `border-*-radius`, in the order top left, top
 * right, bottom right, bottom left, scaled down together where they would overlap, as CSS
 * says. Undefined for square corners; null when a value cannot be read.
 */
export function cornerRadii(
  values: readonly (string | undefined)[],
  width: number,
  height: number
): DisplayRadii | undefined | null {
  const radii: number[] = []
  for (const value of values) {
    const [horizontal, vertical = horizontal] = splitTopLevel(value || '0px', ' ')
    const x = lengthOf(horizontal, width)
    const y = lengthOf(vertical, height)
    if (x === null || y === null) return null
    radii.push(Math.max(0, x), Math.max(0, y))
  }
  if (radii.every((radius) => radius === 0)) return undefined
  const [tlx, tly, trx, tryy, brx, bry, blx, bly] = radii
  const ratios = [
    width / (tlx + trx),
    width / (blx + brx),
    height / (tly + bly),
    height / (tryy + bry)
  ].filter((ratio) => Number.isFinite(ratio))
  const scale = Math.min(1, ...ratios)
  return [
    tlx * scale,
    tly * scale,
    trx * scale,
    tryy * scale,
    brx * scale,
    bry * scale,
    blx * scale,
    bly * scale
  ]
}

/** A box grown by `top`, `right`, `bottom` and `left`; negative amounts shrink it. */
export function outsetRect(
  [x, y, width, height]: DisplayRect,
  top: number,
  right = top,
  bottom = top,
  left = right
): DisplayRect {
  return [x - left, y - top, Math.max(0, width + left + right), Math.max(0, height + top + bottom)]
}

/**
 * The radii of a box grown as {@link outsetRect} grows it: a round corner grows or shrinks with
 * its sides, never below zero, and a square corner stays square.
 */
export function outsetRadii(
  radii: DisplayRadii | undefined,
  top: number,
  right = top,
  bottom = top,
  left = right
): DisplayRadii | undefined {
  if (!radii) return undefined
  const grow = (radius: number, by: number) => (radius > 0 ? Math.max(0, radius + by) : 0)
  const grown: DisplayRadii = [
    grow(radii[0], left),
    grow(radii[1], top),
    grow(radii[2], right),
    grow(radii[3], top),
    grow(radii[4], right),
    grow(radii[5], bottom),
    grow(radii[6], left),
    grow(radii[7], bottom)
  ]
  return grown.every((radius) => radius === 0) ? undefined : grown
}

/** A box's radii with each changed by `change`. */
export function mapRadii(radii: DisplayRadii, change: (radius: number) => number): DisplayRadii {
  const [a, b, c, d, e, f, g, h] = radii
  return [change(a), change(b), change(c), change(d), change(e), change(f), change(g), change(h)]
}

/** One computed `box-shadow`, before it is placed on a box. */
export interface ParsedShadow {
  x: number
  y: number
  blur: number
  spread: number
  color: DisplayColor
  inset: boolean
}

/**
 * The shadows of a computed `box-shadow`, the first on top as CSS lists them; null when one
 * cannot be read. A shadow with a color that paints nothing is left out.
 */
export function boxShadows(value: string | undefined): ParsedShadow[] | null {
  if (!value || value === 'none') return []
  const shadows: ParsedShadow[] = []
  for (const layer of splitTopLevel(value, ',')) {
    const parts = splitTopLevel(layer, ' ')
    const inset = parts.includes('inset')
    const lengths: number[] = []
    let color: DisplayColor | null = null
    let unread = false
    for (const part of parts) {
      if (part === 'inset') continue
      const length = pixels(part)
      if (length !== null) lengths.push(length)
      else if (tryParseColor(part)) color = displayColor(part)
      else unread = true
    }
    if (unread || lengths.length < 2 || lengths.length > 4) return null
    if (!color) continue
    const [x, y, blur = 0, spread = 0] = lengths
    shadows.push({ x, y, blur, spread, color, inset })
  }
  return shadows
}

/** A coordinate without the noise trigonometry leaves in its last digits. */
function rounded(value: number): number {
  return Math.round(value * 1e4) / 1e4
}

const SIDES: Record<string, number> = { top: 0, right: 90, bottom: 180, left: 270 }

/** An angle in degrees, clockwise from up, from `45deg`, `0.5turn`, `1rad` or `100grad`. */
function angle(value: string): number | null {
  const match = /^(-?\d*\.?\d+(?:e[+-]?\d+)?)(deg|turn|rad|grad)$/.exec(value)
  if (!match) return null
  const number = Number(match[1])
  switch (match[2]) {
    case 'turn':
      return number * 360
    case 'rad':
      return (number * 180) / Math.PI
    case 'grad':
      return number * 0.9
    default:
      return number
  }
}

/** The angle of `to right` or `to top left` on a box, as CSS aims corners. */
function directionAngle(words: string[], width: number, height: number): number | null {
  const sides = words.slice(1)
  if (sides.length === 1 && sides[0] in SIDES) return SIDES[sides[0]]
  if (sides.length !== 2 || sides.some((side) => !(side in SIDES))) return null
  const horizontal = Number(sides.includes('right')) - Number(sides.includes('left'))
  const vertical = Number(sides.includes('bottom')) - Number(sides.includes('top'))
  if (horizontal === 0 || vertical === 0) return null
  // The line is perpendicular to the diagonal joining the two other corners.
  return (Math.atan2(horizontal * height, -vertical * width) * 180) / Math.PI
}

/**
 * A gradient's color stops with every place filled in, as CSS does: the first at the start, the
 * last at the end, the ones between spread evenly, none before the one ahead of it. `basis`
 * resolves lengths, and `full` is what an angle stop counts against, for a conic gradient.
 */
function colorStops(
  parts: string[],
  basis: number,
  full: number | null
): { place: number; color: DisplayColor }[] | null {
  const stops: { place: number | null; color: DisplayColor }[] = []
  for (const part of parts) {
    const pieces = splitTopLevel(part, ' ')
    const parsed = tryParseColor(pieces[0])
    // A lone place between two colors is a hint, which bends the blend: not drawn here.
    if (!parsed || pieces.length > 3) return null
    const color: DisplayColor = [parsed.r, parsed.g, parsed.b, parsed.a]
    const places = pieces.slice(1).map((piece) => {
      const turned = full === null ? null : angle(piece)
      if (turned !== null && full !== null) return turned / full
      const length = lengthOf(piece, basis)
      return length === null || basis === 0 ? null : length / basis
    })
    if (places.includes(null)) return null
    if (places.length === 0) stops.push({ place: null, color })
    for (const place of places) stops.push({ place, color })
  }
  if (stops.length < 2) return null
  stops[0].place ??= 0
  const last = stops[stops.length - 1]
  last.place ??= 1
  let floor = Number.NEGATIVE_INFINITY
  for (let index = 0; index < stops.length; index++) {
    const stop = stops[index]
    if (stop.place === null) {
      let next = index
      while (stops[next].place === null) next++
      const end = Math.max(floor, stops[next].place ?? 1)
      for (let between = index; between < next; between++) {
        stops[between].place = floor + ((end - floor) * (between - index + 1)) / (next - index + 1)
      }
    }
    stop.place = Math.max(floor, stop.place ?? floor)
    floor = stop.place
  }
  return stops.map((stop) => ({ place: stop.place ?? 0, color: stop.color }))
}

/**
 * Stops along a line from 0 to 1. A linear gradient whose stops start before its line or end
 * after it has its line stretched to them instead, which draws the same.
 */
function normalized(stops: { place: number; color: DisplayColor }[]): {
  stops: DisplayStop[]
  start: number
  end: number
} {
  const start = Math.min(0, stops[0].place)
  const end = Math.max(1, stops[stops.length - 1].place)
  const span = end - start
  return {
    start,
    end,
    stops: stops.map((stop) => [(stop.place - start) / span, ...stop.color])
  }
}

function linearGradient(
  args: string[],
  [x, y, width, height]: DisplayRect
): DisplayGradient | null {
  let degrees = 180
  let first = 0
  const head = splitTopLevel(args[0], ' ')
  if (head[0] === 'to') {
    const aimed = directionAngle(head, width, height)
    if (aimed === null) return null
    degrees = aimed
    first = 1
  } else {
    const turned = head.length === 1 ? angle(head[0]) : null
    if (turned !== null) {
      degrees = turned
      first = 1
    }
  }
  const radians = (degrees * Math.PI) / 180
  const dx = Math.sin(radians)
  const dy = -Math.cos(radians)
  // As long as the box's projection on the line, so each end lands on a corner.
  const length = Math.abs(width * dx) + Math.abs(height * dy)
  const placed = colorStops(args.slice(first), length, null)
  if (!placed || length === 0) return null
  const { stops, start, end } = normalized(placed)
  const centerX = x + width / 2
  const centerY = y + height / 2
  const at = (place: number): [number, number] => [
    rounded(centerX + dx * length * (place - 0.5)),
    rounded(centerY + dy * length * (place - 0.5))
  ]
  return { kind: 'linear', from: at(start), to: at(end), stops }
}

/** A place on a box from `at <x> <y>`, each a length, a percentage or a side. */
function placeOn(words: string[], [x, y, width, height]: DisplayRect): [number, number] | null {
  const keyword: Record<string, string> = {
    left: '0%',
    top: '0%',
    center: '50%',
    right: '100%',
    bottom: '100%'
  }
  if (words.length === 0) return [x + width / 2, y + height / 2]
  const [horizontal, vertical = 'center'] = words
  const px = lengthOf(keyword[horizontal] ?? horizontal, width)
  const py = lengthOf(keyword[vertical] ?? vertical, height)
  return px === null || py === null ? null : [x + px, y + py]
}

/** The radii of a radial gradient from its size words, on a box whose center lies at `left`, `top`. */
function radialRadii(
  sizes: string[],
  circle: boolean,
  [, , width, height]: DisplayRect,
  left: number,
  top: number
): [number | null, number | null] | null {
  const farX = Math.max(Math.abs(left), Math.abs(width - left))
  const farY = Math.max(Math.abs(top), Math.abs(height - top))
  const nearX = Math.min(Math.abs(left), Math.abs(width - left))
  const nearY = Math.min(Math.abs(top), Math.abs(height - top))
  const both = (x: number, y: number, round: number): [number, number] =>
    circle ? [round, round] : [x, y]
  switch (sizes.at(0) ?? 'farthest-corner') {
    case 'farthest-corner':
      // An ellipse through the farthest corner keeps the proportions of the farthest sides.
      return both(farX * Math.SQRT2, farY * Math.SQRT2, Math.hypot(farX, farY))
    case 'farthest-side':
      return both(farX, farY, Math.max(farX, farY))
    case 'closest-side':
      return both(nearX, nearY, Math.min(nearX, nearY))
    default:
      if (sizes.length === 1) return [pixels(sizes[0]), pixels(sizes[0])]
      if (sizes.length === 2) return [lengthOf(sizes[0], width), lengthOf(sizes[1], height)]
      return null
  }
}

function radialGradient(args: string[], rect: DisplayRect): DisplayGradient | null {
  const head = splitTopLevel(args[0], ' ')
  const shaped = !tryParseColor(head[0])
  const at = shaped ? head.indexOf('at') : -1
  const center = placeOn(at === -1 ? [] : head.slice(at + 1), rect)
  if (!center) return null
  const shape = shaped ? head.slice(0, at === -1 ? head.length : at) : []
  const sizes = shape.filter((word) => word !== 'circle' && word !== 'ellipse')
  const radii = radialRadii(
    sizes,
    shape.includes('circle'),
    rect,
    center[0] - rect[0],
    center[1] - rect[1]
  )
  const [radiusX, radiusY] = radii ?? [null, null]
  if (radiusX === null || radiusY === null || radiusX <= 0 || radiusY <= 0) return null
  const placed = colorStops(args.slice(shaped ? 1 : 0), radiusX, null)
  if (!placed || placed[0].place < 0 || placed[placed.length - 1].place > 1) return null
  return {
    kind: 'radial',
    center,
    radiusX,
    radiusY,
    stops: placed.map((stop) => [stop.place, ...stop.color])
  }
}

function conicGradient(args: string[], rect: DisplayRect): DisplayGradient | null {
  const head = splitTopLevel(args[0], ' ')
  const shaped = head[0] === 'from' || head[0] === 'at'
  let start = 0
  let words = shaped ? head : []
  if (words[0] === 'from') {
    const turned = angle(words[1] ?? '')
    if (turned === null) return null
    start = turned
    words = words.slice(2)
  }
  if (words.length > 0 && words[0] !== 'at') return null
  const center = placeOn(words.slice(1), rect)
  const placed = colorStops(args.slice(shaped ? 1 : 0), 1, 360)
  if (!center || !placed || placed[0].place < 0 || placed[placed.length - 1].place > 1) return null
  return {
    kind: 'conic',
    center,
    angle: start,
    stops: placed.map((stop) => [stop.place, ...stop.color])
  }
}

/**
 * One layer of a computed `background-image` as a gradient over `rect`; null for what is not a
 * gradient this list draws, such as a repeating one or one with color hints.
 */
export function gradientOf(value: string, rect: DisplayRect): DisplayGradient | null {
  const match = /^(linear|radial|conic)-gradient\((.*)\)$/s.exec(value.trim())
  if (!match) return null
  const args = splitTopLevel(match[2], ',')
  if (args.length < 2) return null
  if (match[1] === 'linear') return linearGradient(args, rect)
  return match[1] === 'radial' ? radialGradient(args, rect) : conicGradient(args, rect)
}
