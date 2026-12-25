// Keys on a timeline: what one property of a layer is at given times. A track is written as a CSS
// animation whose name says all its keys, as `kalka-key-opacity-t0v0eo-t600v1`, so wherever the
// layer's CSS goes, a page can write the `@keyframes` rule from the name alone.

import { MOTION_EASINGS, motionEasingAt, motionEasingCSS, type MotionEasing } from './easing'

export const MOTION_PROPERTIES = ['opacity', 'position', 'scale', 'rotation', 'blur'] as const
export type MotionProperty = (typeof MOTION_PROPERTIES)[number]

/**
 * A value at a time. Opacity goes from 0 to 1, position is how far the layer is from its place in
 * pixels, x then y, scale is 1 at rest, rotation is in degrees and blur in pixels.
 */
export interface MotionKey {
  /** Milliseconds from the start of the screen. */
  time: number
  value: readonly number[]
  /** How the value leaves this key for the next. */
  easing: MotionEasing
}

export interface MotionTrack {
  property: MotionProperty
  /** In order of time, one at most at each. */
  keys: readonly MotionKey[]
}

const REST: Record<MotionProperty, readonly number[]> = {
  opacity: [1],
  position: [0, 0],
  scale: [1],
  rotation: [0],
  blur: [0]
}

/** What a property is on a layer that no track moves. */
export const motionRest = (property: MotionProperty): readonly number[] => REST[property]

const EASING_CODES: Record<MotionEasing, string> = {
  linear: 'l',
  in: 'i',
  out: 'o',
  'in-out': 'b',
  spring: 's',
  hold: 'h'
}

const round = (value: number) => Math.round(value * 1000) / 1000

/** A number as a CSS name can hold it: `n` for minus and `p` for the point. */
const written = (value: number) => String(round(value)).replace('-', 'n').replace('.', 'p')
const read = (text: string) => Number(text.replace('n', '-').replace('p', '.'))

const NUMBER = 'n?\\d+(?:p\\d+)?'
const KEY = `t\\d+v${NUMBER}(?:w${NUMBER})?(?:e[liobsh])?`
const NAME = `kalka-key-(${MOTION_PROPERTIES.join('|')})((?:-${KEY})+)`
const NAMES = new RegExp(`\\b${NAME}(?![\\w-])`, 'g')
const KEYS = new RegExp(`t(\\d+)v(${NUMBER})(?:w(${NUMBER}))?(?:e([liobsh]))?`, 'g')

/** Keys in order of time, the last of those at one time staying. */
export function orderedKeys(keys: readonly MotionKey[]): MotionKey[] {
  const byTime = new Map(keys.map((key) => [Math.max(0, Math.round(key.time)), key]))
  return [...byTime]
    .map(([time, key]) => ({ ...key, time }))
    .toSorted((one, other) => one.time - other.time)
}

function trackName({ property, keys }: MotionTrack): string {
  const start = keys[0]?.time ?? 0
  const steps = keys.map(({ time, value, easing }) => {
    const numbers = value.map((number, index) => (index === 0 ? 'v' : 'w') + written(number))
    return `-t${time - start}${numbers.join('')}e${EASING_CODES[easing]}`
  })
  return `kalka-key-${property}${steps.join('')}`
}

function namedKeys(property: MotionProperty, text: string): MotionKey[] {
  return [...text.matchAll(KEYS)].map(([, time, first = '0', second = '0', code]) => ({
    time: Number(time),
    value: property === 'position' ? [read(first), read(second)] : [read(first)],
    easing: MOTION_EASINGS.find((easing) => EASING_CODES[easing] === code) ?? 'linear'
  }))
}

/** A value as the CSS property that shows it, without moving anything around the layer. */
function declaration(
  property: MotionProperty,
  [first = 0, second = 0]: readonly number[]
): Record<string, string> {
  const value = round(first)
  if (property === 'opacity') return { opacity: String(value) }
  if (property === 'scale') return { scale: String(value) }
  if (property === 'rotation') return { rotate: `${value}deg` }
  if (property === 'blur') return { filter: `blur(${Math.max(0, value)}px)` }
  return { translate: `${value}px ${round(second)}px` }
}

/** The time from the first key to the last; a single key still needs some to play in. */
const spanOf = (keys: readonly MotionKey[]) =>
  Math.max(1, (keys.at(-1)?.time ?? 0) - (keys[0]?.time ?? 0))

/** The value a track has before and at its end, for a rule that needs both. */
function wholeSpan(keys: readonly MotionKey[]): readonly MotionKey[] {
  return keys.length === 1 ? keys.flatMap((key) => [key, { ...key, time: key.time + 1 }]) : keys
}

/** The `@keyframes` rules of the tracks that some CSS or HTML names. */
export function motionKeyframesCSS(source: string): string {
  const rules = new Map<string, string>()
  for (const [name, named, text = ''] of source.matchAll(NAMES)) {
    const property = MOTION_PROPERTIES.find((candidate) => candidate === named)
    if (!property || rules.has(name)) continue
    const keys = wholeSpan(namedKeys(property, text))
    const span = spanOf(keys)
    const steps = keys.map(({ time, value, easing }) => {
      const css = Object.entries(declaration(property, value)).map((entry) => entry.join(':'))
      const curve = `animation-timing-function:${motionEasingCSS(easing)}`
      return `${round((time / span) * 100)}%{${[...css, curve].join(';')}}`
    })
    rules.set(name, `@keyframes ${name}{${steps.join('')}}`)
  }
  return [...rules]
    .toSorted(([one], [other]) => (one < other ? -1 : 1))
    .map(([, css]) => css)
    .join('')
}

/** The value of `animation` that plays these tracks. */
export function motionAnimation(tracks: readonly MotionTrack[]): string {
  return tracks
    .map((track) => {
      const start = track.keys[0]?.time ?? 0
      return `${trackName(track)} ${spanOf(track.keys)}ms linear ${start}ms both`
    })
    .join(', ')
}

const PLAYED = new RegExp(`^${NAME}\\s+(\\d+)ms\\s+linear(?:\\s+(\\d+)ms)?\\s+both$`)

/** The tracks a value of `animation` plays, or null when it plays anything else. */
export function readMotionAnimation(animation: string | undefined): MotionTrack[] | null {
  if (!animation?.includes('kalka-key-')) return null
  const tracks: MotionTrack[] = []
  for (const part of animation.split(',')) {
    const match = PLAYED.exec(part.trim())
    const property = MOTION_PROPERTIES.find((candidate) => candidate === match?.[1])
    if (!match || !property) return null
    const [, , text = '', duration, delay = '0'] = match
    const keys = namedKeys(property, text)
    // A duration changed by hand stretches the keys, as it does in the browser.
    const stretch = keys.length > 1 ? Number(duration) / spanOf(keys) : 1
    tracks.push({
      property,
      keys: keys.map((key) => ({
        ...key,
        time: Math.round(Number(delay) + key.time * stretch)
      }))
    })
  }
  return tracks
}

/** What a track's property is at a time, between its keys as on them. */
export function motionValueAt({ property, keys }: MotionTrack, time: number): readonly number[] {
  const after = keys.findIndex((key) => key.time > time)
  const from = after === -1 ? keys.at(-1) : keys[after - 1]
  const to = after === -1 ? undefined : keys[after]
  if (!from) return to?.value ?? motionRest(property)
  if (!to) return from.value
  const share = motionEasingAt(from.easing, (time - from.time) / (to.time - from.time))
  return from.value.map((value, index) => value + ((to.value[index] ?? value) - value) * share)
}

/** A track as Web Animations takes it, for elements that do not carry its CSS. */
export function motionTrackEffect({ property, keys }: MotionTrack) {
  const shown = wholeSpan(keys)
  const start = shown[0]?.time ?? 0
  const span = spanOf(shown)
  return {
    keyframes: shown.map(({ time, value, easing }) => ({
      ...declaration(property, value),
      offset: (time - start) / span,
      easing: motionEasingCSS(easing)
    })),
    options: { duration: span, delay: start, easing: 'linear', fill: 'both' as const }
  }
}
