import { clamp } from 'es-toolkit'

import { springSamples, type CubicBezier, type Spring } from '@kalka/scene-graph'

/** The easing editor's graph: time runs across, progress runs up. */
export const GRAPH = { width: 200, height: 120 }
const PADDING = 10
/** Progress shown, past 0 and 1 so back easings and bouncy springs stay in view. */
const PROGRESS = { low: -0.5, high: 1.5 }
const INNER = { width: GRAPH.width - PADDING * 2, height: GRAPH.height - PADDING * 2 }

export const graphX = (time: number) => PADDING + time * INNER.width
export const graphY = (progress: number) =>
  PADDING + ((PROGRESS.high - progress) / (PROGRESS.high - PROGRESS.low)) * INNER.height

const point = (time: number, progress: number) => `${graphX(time)},${graphY(progress)}`

/** A bezier's end that a handle bends: the start's is 1, the end's is 2. */
export type Handle = 1 | 2

/** A bezier the document can hold: time stays within the animation, progress may overshoot. */
export function boundedBezier({ x1, y1, x2, y2 }: CubicBezier): CubicBezier {
  return {
    x1: clamp(x1, 0, 1),
    y1: clamp(y1, -1, 2),
    x2: clamp(x2, 0, 1),
    y2: clamp(y2, -1, 2)
  }
}

/** A spring that settles. */
export function boundedSpring({ mass, stiffness, damping }: Spring): Spring {
  return {
    mass: clamp(mass, 0.01, 100),
    stiffness: clamp(stiffness, 1, 10_000),
    damping: clamp(damping, 0, 1000)
  }
}

const hundredths = (value: number) => Math.round(value * 100) / 100

/** The curve with one handle at a window point of the graph drawn in `area`, to the hundredth. */
export function bendBezier(
  curve: CubicBezier,
  handle: Handle,
  at: { clientX: number; clientY: number },
  area: Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>
): CubicBezier {
  const across = ((at.clientX - area.left) * GRAPH.width) / Math.max(1, area.width) - PADDING
  const down = ((at.clientY - area.top) * GRAPH.height) / Math.max(1, area.height) - PADDING
  const x = across / INNER.width
  const y = PROGRESS.high - (down / INNER.height) * (PROGRESS.high - PROGRESS.low)
  const bent = boundedBezier({ ...curve, [`x${handle}`]: x, [`y${handle}`]: y })
  return handle === 1
    ? { ...curve, x1: hundredths(bent.x1), y1: hundredths(bent.y1) }
    : { ...curve, x2: hundredths(bent.x2), y2: hundredths(bent.y2) }
}

export function bezierPath({ x1, y1, x2, y2 }: CubicBezier): string {
  return `M${point(0, 0)} C${point(x1, y1)} ${point(x2, y2)} ${point(1, 1)}`
}

export function springPath(spring: Spring): string {
  const { values } = springSamples(spring)
  const end = Math.max(1, values.length - 1)
  return `M${values.map((progress, index) => point(index / end, progress)).join(' L')}`
}
