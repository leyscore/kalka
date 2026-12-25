import type { Rect, Vector } from '@kalka/scene-graph/primitives'

/**
 * How an arrow goes from one screen to another: in straight lines with right angles, through the
 * space between the screens rather than over them. Everything is in canvas units.
 */
export interface ArrowRoute {
  points: Vector[]
  /** The segment that the label sits on, by the index of its start. */
  labelled: number
}

/** The canvas axis that an arrow leaves and arrives along. */
type Axis = 'x' | 'y'
/** A box along one axis and across it, so that one drawing serves both axes. */
interface Span {
  start: number
  end: number
  low: number
  high: number
}

/** Arrows between screens side by side stay in the part people look at, not halfway down a page. */
const HEAD = 800
/** Share of the shorter side that must face the other screen for a straight arrow. */
const FACING = 0.5
/** How far an arrow that goes around screens stays from them. */
const CLEARANCE = 80
/** What counts as over a screen, so that running along its edge does not. */
const INSET = 1

function spanOn(axis: Axis, { x, y, width, height }: Rect): Span {
  return axis === 'x'
    ? { start: x, end: x + width, low: y, high: y + height }
    : { start: y, end: y + height, low: x, high: x + width }
}

function pointOn(axis: Axis, along: number, across: number): Vector {
  return axis === 'x' ? { x: along, y: across } : { x: across, y: along }
}

/** A place across a side, at a fraction of the part of it that people look at. */
function across(axis: Axis, low: number, high: number, lane: number): number {
  return low + lane * (axis === 'x' ? Math.min(high - low, HEAD) : high - low)
}

/** The space between two boxes along an axis; less than nothing when they overlap there. */
function gapOn(axis: Axis, from: Rect, to: Rect): number {
  const a = spanOn(axis, from)
  const b = spanOn(axis, to)
  return Math.max(b.start - a.end, a.start - b.end)
}

/** Straight across the space between two screens, or with one step in the middle of it. */
function direct(axis: Axis, from: Rect, to: Rect, lane: number): ArrowRoute | null {
  if (gapOn(axis, from, to) < 0) return null
  const a = spanOn(axis, from)
  const b = spanOn(axis, to)
  const isForward = b.start >= a.end
  const start = isForward ? a.end : a.start
  const end = isForward ? b.start : b.end
  const low = Math.max(a.low, b.low)
  const high = Math.min(a.high, b.high)
  if (high - low >= FACING * Math.min(a.high - a.low, b.high - b.low)) {
    const at = across(axis, low, high, lane)
    return { points: [pointOn(axis, start, at), pointOn(axis, end, at)], labelled: 0 }
  }
  const left = across(axis, a.low, a.high, lane)
  const reached = across(axis, b.low, b.high, lane)
  const middle = start + (end - start) * lane
  return {
    points: [
      pointOn(axis, start, left),
      pointOn(axis, middle, left),
      pointOn(axis, middle, reached),
      pointOn(axis, end, reached)
    ],
    labelled: 2
  }
}

/** Out of one side of both screens, past every screen in between: above, below or beside them. */
function around(
  axis: Axis,
  isBefore: boolean,
  { from, to, screens }: { from: Rect; to: Rect; screens: readonly Rect[] },
  lane: number
): ArrowRoute {
  const a = spanOn(axis, from)
  const b = spanOn(axis, to)
  const left = across(axis, a.low, a.high, lane)
  const reached = across(axis, b.low, b.high, lane)
  const row = { start: Math.min(a.start, b.start), end: Math.max(a.end, b.end) }
  const passed = screens
    .map((screen) => spanOn(axis, screen))
    .filter(
      (span) =>
        span.start < row.end &&
        span.end > row.start &&
        span.low < Math.max(left, reached) &&
        span.high > Math.min(left, reached)
    )
  const reach = CLEARANCE * 2 * lane
  const at = isBefore
    ? Math.min(row.start, ...passed.map((span) => span.start)) - reach
    : Math.max(row.end, ...passed.map((span) => span.end)) + reach
  return {
    points: [
      pointOn(axis, isBefore ? a.start : a.end, left),
      pointOn(axis, at, left),
      pointOn(axis, at, reached),
      pointOn(axis, isBefore ? b.start : b.end, reached)
    ],
    labelled: 1
  }
}

function crosses(from: Vector, to: Vector, { x, y, width, height }: Rect): boolean {
  return (
    Math.max(from.x, to.x) > x + INSET &&
    Math.min(from.x, to.x) < x + width - INSET &&
    Math.max(from.y, to.y) > y + INSET &&
    Math.min(from.y, to.y) < y + height - INSET
  )
}

/** How many times a route goes over a screen. */
function crossings({ points }: ArrowRoute, screens: readonly Rect[]): number {
  let count = 0
  for (const [index, to] of points.entries()) {
    const from = points.at(index - 1)
    if (index > 0 && from) count += screens.filter((screen) => crosses(from, to, screen)).length
  }
  return count
}

/** Whether two screens have others above them and none below, as the last level of a site map. */
function areLast(from: Rect, to: Rect, screens: readonly Rect[]): boolean {
  const top = Math.min(from.y, to.y)
  const bottom = Math.max(from.y + from.height, to.y + to.height)
  return (
    screens.some((screen) => screen.y + screen.height <= top) &&
    !screens.some((screen) => screen.y >= bottom)
  )
}

/**
 * The route between two screens among all those of the page: across the narrower space between
 * them, which is the one between two levels of a site map, unless that goes over other screens.
 * `lane`, from 0 to 1, keeps the arrows of two screens that lead to each other apart.
 */
export function arrowRoute(from: Rect, to: Rect, screens: readonly Rect[], lane = 0.5): ArrowRoute {
  const isAcross = gapOn('y', from, to) < 0 || gapOn('x', from, to) < gapOn('y', from, to)
  const axes: Axis[] = isAcross && gapOn('x', from, to) >= 0 ? ['x', 'y'] : ['y', 'x']
  const ends = { from, to, screens }
  // Below the last level nothing else passes; elsewhere, above is where people look at a page.
  const isAbove = !areLast(from, to, screens)
  const routes = [
    ...axes.flatMap((axis) => direct(axis, from, to, lane) ?? []),
    around('y', isAbove, ends, lane),
    around('y', !isAbove, ends, lane),
    around('x', true, ends, lane),
    around('x', false, ends, lane)
  ]
  let best = routes[0]
  let fewest = crossings(best, screens)
  for (const route of routes) {
    if (fewest === 0) break
    const count = crossings(route, screens)
    if (count < fewest) [best, fewest] = [route, count]
  }
  return best
}
