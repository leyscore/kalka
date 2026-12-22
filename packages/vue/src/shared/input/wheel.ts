import { clamp } from 'es-toolkit/math'

/** Pixels one unit of a wheel event's delta stands for: a pixel, a line, or a page. */
const PIXELS_PER_UNIT: Partial<Record<number, number>> = { 0: 1, 1: 40, 2: 800 }

/*
 * Wheel navigation follows Figma's, measured in Figma 126 with real trackpad recordings and its
 * own wheel handler. Every event pans twice its delta, at most 120 px. Ctrl+wheel, which is how
 * Chromium reports a touchpad pinch (deltaY = -100 ln scale), zooms by 2^(-deltaY / 50); a
 * mouse wheel zoom (Meta+wheel, or Ctrl with a Windows wheel notch) zooms by e^(-0.005 deltaY).
 */
const PAN_SCALE = 2
const MAX_PAN_PER_EVENT = 120
const PINCH_ZOOM_PER_DELTA = Math.LN2 / 50
const WHEEL_ZOOM_PER_DELTA = 0.005
const MAX_ZOOM_STEP = Math.log(10)

/*
 * Windows reports each mouse wheel notch as wheelDelta 120. Figma moves 8 units per notch and
 * multiplies the step by 2.5 for each notch that follows within 50 ms in the same direction, up
 * to 120 units, or 40 while zooming, so a slow turn moves 16 px and a fast spin speeds up.
 */
const WHEEL_NOTCH = 120
const MIN_WHEEL_NOTCH = 99
const NOTCH_STEP = 8
const NOTCH_ACCELERATION = 2.5
const NOTCH_ACCELERATION_WINDOW_MS = 50
const MAX_NOTCH_PAN = 120
const MAX_NOTCH_ZOOM = 40

/**
 * Chromium encodes a pinch as Ctrl+wheel with deltaY = -100 ln(scale), while WebKit reports the
 * gesture's scale. Raising the scale to this power zooms a WebKit pinch as far as the same pinch
 * zooms in Chromium.
 */
export const PINCH_SCALE_EXPONENT = 100 * PINCH_ZOOM_PER_DELTA

type WheelPanInput = Pick<WheelEvent, 'deltaX' | 'deltaY' | 'deltaMode' | 'shiftKey'>
type WheelModifierInput = Pick<WheelEvent, 'ctrlKey' | 'metaKey'>

/** The wheel event fields navigation reads; `wheelDeltaX/Y` are Chromium's legacy notch fields. */
export type WheelInput = WheelPanInput &
  WheelModifierInput &
  Pick<WheelEvent, 'timeStamp'> & { wheelDeltaX?: number; wheelDeltaY?: number }

/** How far something moves, in whichever pixels the caller works in. */
export type PixelDelta = { dx: number; dy: number }
type WheelPlatform = 'mac' | 'windows' | 'other'
export type WheelStep = { kind: 'pan'; dx: number; dy: number } | { kind: 'zoom'; scale: number }

function currentWheelPlatform(): WheelPlatform {
  const platform = typeof navigator === 'undefined' ? '' : navigator.platform
  if (/Mac|iPhone|iPad|iPod/.test(platform)) return 'mac'
  return platform.includes('Win') ? 'windows' : 'other'
}

function inPixels({ deltaX, deltaY, deltaMode }: WheelPanInput): PixelDelta {
  const unit = PIXELS_PER_UNIT[deltaMode] ?? 1
  return { dx: deltaX * unit, dy: deltaY * unit }
}

export function isWheelZoom({ ctrlKey, metaKey }: WheelModifierInput): boolean {
  return ctrlKey || metaKey
}

/** Shift turns a wheel that only goes up and down sideways. */
function sideways(delta: PixelDelta, shiftKey: boolean): PixelDelta {
  const isVertical = Math.abs(delta.dy) > Math.abs(delta.dx)
  return shiftKey && isVertical ? { dx: delta.dy, dy: 0 } : delta
}

export function wheelPanDelta(event: WheelPanInput): PixelDelta {
  return sideways(inPixels(event), event.shiftKey)
}

/** The same movement `by` times as far, no farther than `max`. */
function lengthen({ dx, dy }: PixelDelta, by: number, max: number): PixelDelta {
  const far = Math.hypot(dx, dy) * by
  const factor = far > max ? (by * max) / far : by
  return { dx: dx * factor, dy: dy * factor }
}

/** The notches a Windows mouse wheel turned, or null for a touchpad's finer movement. */
function windowsNotches(event: WheelInput): PixelDelta | null {
  if (!Number.isInteger(event.deltaX) || !Number.isInteger(event.deltaY)) return null
  const { wheelDeltaX, wheelDeltaY } = event
  const turned =
    wheelDeltaX === undefined || wheelDeltaY === undefined
      ? inPixels(event)
      : { dx: -wheelDeltaX, dy: -wheelDeltaY }
  if (Math.max(Math.abs(turned.dx), Math.abs(turned.dy)) < MIN_WHEEL_NOTCH) return null
  return { dx: turned.dx / WHEEL_NOTCH, dy: turned.dy / WHEEL_NOTCH }
}

/** How far each notch moves: farther while they follow each other fast in one direction. */
function createNotchSteps() {
  let last = { time: -Infinity, signX: 0, signY: 0, step: 0 }
  return (time: number, { dx, dy }: PixelDelta): number => {
    const signX = Math.sign(dx)
    const signY = Math.sign(dy)
    const isFast = time - last.time < NOTCH_ACCELERATION_WINDOW_MS
    const goesOn = isFast && signX === last.signX && signY === last.signY
    // The step stops growing at the largest movement, so a long fast spin cannot overflow it.
    const step = goesOn ? Math.min(last.step * NOTCH_ACCELERATION, MAX_NOTCH_PAN) : NOTCH_STEP
    last = { time, signX, signY, step }
    return step
  }
}

/**
 * Turns wheel events into pan and zoom steps. It keeps the last Windows notch so a fast spin
 * accelerates, so each canvas uses its own.
 */
export function createWheelSteps(platform: WheelPlatform = currentWheelPlatform()) {
  const notchStep = createNotchSteps()

  return (event: WheelInput): WheelStep => {
    const zooms = isWheelZoom(event)
    const notches = platform === 'windows' ? windowsNotches(event) : null
    const delta = notches
      ? lengthen(
          notches,
          notchStep(event.timeStamp, notches),
          zooms ? MAX_NOTCH_ZOOM : MAX_NOTCH_PAN
        )
      : inPixels(event)
    if (!zooms) {
      const pan = lengthen(sideways(delta, event.shiftKey), PAN_SCALE, MAX_PAN_PER_EVENT)
      return { kind: 'pan', ...pan }
    }
    // Ctrl without a wheel's notches is how Chromium reports a pinch.
    const perDelta = event.ctrlKey && !notches ? PINCH_ZOOM_PER_DELTA : WHEEL_ZOOM_PER_DELTA
    const exponent = clamp(-delta.dy * perDelta, -MAX_ZOOM_STEP, MAX_ZOOM_STEP)
    return { kind: 'zoom', scale: Math.exp(exponent) }
  }
}
