import { range } from 'es-toolkit/math'

import { motionValueAt, type MotionTrack } from '@kalka/dom-css/export'

/** The heights in a lane of a track's lowest and highest keys, in hundredths from the top. */
const LOW = 74
const HIGH = 26
/** How many lines draw the way from one key to the next. */
const STEPS = 24

/** A track as its lane draws it: the height of each key, and the line of the values between. */
export interface LaneCurve {
  heights: readonly number[]
  /** An SVG path, in a box of `length` by 100. */
  path: string
}

/** Draws what a track does over time, so its easings show. */
export function laneCurve(track: MotionTrack | undefined): LaneCurve {
  const keys = track?.keys ?? []
  if (!track || keys.length === 0) return { heights: [], path: '' }
  const extent = (part: number) => {
    const values = keys.map(({ value }) => value[part] ?? 0)
    return { part, from: Math.min(...values), spread: Math.max(...values) - Math.min(...values) }
  }
  // A position goes along x and y: the lane shows the one that changes most.
  const [x, y] = [extent(0), extent(1)]
  const { part, from, spread } = y.spread > x.spread ? y : x
  const height = (value: readonly number[]) =>
    spread === 0 ? 50 : LOW - ((LOW - HIGH) * ((value[part] ?? 0) - from)) / spread

  const heights = keys.map(({ value }) => height(value))
  const points = keys.slice(0, -1).flatMap((key, index) => {
    const lasts = (keys[index + 1]?.time ?? key.time) - key.time
    return range(STEPS).map((step) => key.time + (lasts * step) / STEPS)
  })
  const last = keys.at(-1)
  const line = points.map((time) => `${time},${height(motionValueAt(track, time)).toFixed(1)}`)
  const path =
    last && line.length > 0 ? `M${[...line, `${last.time},${heights.at(-1)}`].join('L')}` : ''
  return { heights, path }
}
