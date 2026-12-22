import { SELECTION_COLOR } from '@kalka/core/constants'
import { vectorHandleId, vectorHandleParts } from '@kalka/core/vector'
import type { Color, Vector } from '@kalka/scene-graph/primitives'

import { dot, line, screenPoint } from '#vue/canvas/svg-overlay/draw'
import type { OverlayContext } from '#vue/canvas/svg-overlay/layers/selection'
import { CONTEXT_ALPHA } from '#vue/canvas/svg-overlay/look'
import { css, WHITE, type OverlayShape } from '#vue/canvas/svg-overlay/shapes'

export const VERTEX_RADIUS = 3
/** Half the size of a curve's handle. */
const HANDLE_REACH = 2.5
/** The first vertex grows by this when the next click closes the path. */
export const CLOSING_GROWTH = 2
/** Width of the path the pen has drawn so far. */
export const DRAWN_WIDTH = 2

type NodeEditState = NonNullable<OverlayContext['overlays']['nodeEditState']>
type PenState = NonNullable<OverlayContext['overlays']['penState']>
type Segment = PenState['segments'][number]
type ToScreen = (x: number, y: number) => Vector

const solid = (r: number, g: number, b: number): string => {
  const color: Color = { r, g, b, a: 1 }
  return css(color)
}

/** rgb(47,91,234), Kalka blue. */
const BLUE = solid(0.184, 0.357, 0.918)
/** rgb(107,141,242), a hovered handle. */
const LIGHT_BLUE = solid(0.42, 0.553, 0.949)
const ARM_GRAY = solid(0.6, 0.6, 0.6)
/** rgb(178,178,178), the thin outline drawn over a path being edited or drawn. */
const PATH_GRAY = solid(0.698, 0.698, 0.698)
const BLACK = solid(0, 0, 0)

const TANGENTS = ['tangentStart', 'tangentEnd'] as const

function toScreenOf({ view }: OverlayContext): ToScreen {
  return (x, y) => screenPoint(view, { x, y })
}

const isZero = ({ x, y }: Vector) => x === 0 && y === 0
const add = (a: Vector, b: Vector): Vector => ({ x: a.x + b.x, y: a.y + b.y })

// ------------------------------------------------------------------ path data

/** Writes SVG path commands in screen pixels for points of the canvas. */
function pathWriter(toScreen: ToScreen) {
  let d = ''
  const write = (command: string, ...points: Vector[]) => {
    const numbers = points.map(({ x, y }) => {
      const at = toScreen(x, y)
      return `${at.x} ${at.y}`
    })
    d += command + numbers.join(' ')
  }
  return {
    move: (to: Vector) => write('M', to),
    line: (to: Vector) => write('L', to),
    /** A curve pulled by a control point at either end. */
    curve: (out: Vector, into: Vector, to: Vector) => write('C', out, into, to),
    close: () => write('Z'),
    data: () => d
  }
}

type PathWriter = ReturnType<typeof pathWriter>

/** Draws a segment on from one of its ends, and returns the other. */
function follow(path: PathWriter, segment: Segment, from: number, vertices: Vector[]): number {
  const isForward = segment.start === from
  const to = isForward ? segment.end : segment.start
  const { tangentStart, tangentEnd } = segment
  const [out, into] = isForward ? [tangentStart, tangentEnd] : [tangentEnd, tangentStart]
  if (isZero(out) && isZero(into)) path.line(vertices[to])
  else path.curve(add(vertices[from], out), add(vertices[to], into), vertices[to])
  return to
}

/** The vertex a region's loop sets off from: the one its second segment does not share. */
function loopStart(loop: readonly number[], segments: readonly Segment[]): number {
  const { start, end } = segments[loop[0]]
  if (loop.length === 1) return start
  const next = segments[loop[1]]
  return next.start === end || next.end === end ? start : end
}

/** Draws segments as the longest runs they make, from loose ends first. */
function drawRuns(path: PathWriter, segments: readonly Segment[], vertices: Vector[]) {
  const around = new Map<number, Segment[]>()
  for (const segment of segments)
    for (const vertex of [segment.start, segment.end]) {
      const met = around.get(vertex)
      if (met) met.push(segment)
      else around.set(vertex, [segment])
    }
  const left = new Set(segments)
  const nextFrom = (vertex: number) => around.get(vertex)?.find((segment) => left.has(segment))
  const run = (from: number) => {
    let segment = nextFrom(from)
    if (segment) path.move(vertices[from])
    for (let at = from; segment; segment = nextFrom(at)) {
      left.delete(segment)
      at = follow(path, segment, at, vertices)
    }
  }
  for (const [vertex, met] of around) if (met.length === 1) run(vertex)
  // Closed runs have no loose end, and start anywhere.
  for (const { start } of segments) run(start)
}

/** A vector network as SVG path data in screen pixels: region loops closed, the rest open. */
export function vectorNetworkPathData(
  { vertices, segments, regions }: Pick<NodeEditState, 'vertices' | 'segments' | 'regions'>,
  toScreen: ToScreen
): string {
  const path = pathWriter(toScreen)
  const loops = regions.flatMap((region) => region.loops).filter((loop) => loop.length > 0)
  for (const loop of loops) {
    let at = loopStart(loop, segments)
    path.move(vertices[at])
    for (const index of loop) at = follow(path, segments[index], at, vertices)
    path.close()
  }
  const enclosed = new Set(loops.flat())
  const open = segments.filter((_, index) => !enclosed.has(index))
  drawRuns(path, open, vertices)
  return path.data()
}

// ------------------------------------------------------------------ node edit

/** Vertices whose tangent handles show: the selected ones, owners of selected handles, and their neighbours. */
export function handleVisibleVertices(
  selectedVertexIndices: ReadonlySet<number>,
  selectedHandles: ReadonlySet<number>,
  segments: readonly Segment[]
): Set<number> {
  const inPlay = new Set(selectedVertexIndices)
  for (const id of selectedHandles) {
    const handle = vectorHandleParts(id)
    const segment = handle ? segments.at(handle.segmentIndex) : undefined
    if (segment) inPlay.add(handle?.tangentField === 'tangentStart' ? segment.start : segment.end)
  }
  const neighbours = segments.flatMap(({ start, end }) => [
    ...(inPlay.has(start) ? [end] : []),
    ...(inPlay.has(end) ? [start] : [])
  ])
  return new Set([...inPlay, ...neighbours])
}

/** How a tangent handle shows: its arm, and its diamond, whose outline goes under the fill. */
interface HandleLook {
  arm: string
  fill: string
  outline: string
  /** Only the outer half of it shows. */
  outlineWidth: number
}

const HANDLE_LOOKS: Record<'idle' | 'hovered' | 'selected', HandleLook> = {
  idle: { arm: ARM_GRAY, fill: WHITE, outline: BLUE, outlineWidth: 1 },
  hovered: { arm: LIGHT_BLUE, fill: LIGHT_BLUE, outline: WHITE, outlineWidth: 3 },
  selected: { arm: BLUE, fill: BLUE, outline: WHITE, outlineWidth: 3 }
}

function tangentHandle(from: Vector, to: Vector, look: HandleLook): OverlayShape[] {
  const reach = HANDLE_REACH
  const points = [to.x, to.y - reach, to.x + reach, to.y, to.x, to.y + reach, to.x - reach, to.y]
  return [
    line(from, to, { stroke: look.arm, strokeWidth: 1 }),
    { type: 'polygon', points, stroke: look.outline, strokeWidth: look.outlineWidth },
    { type: 'polygon', points, fill: look.fill }
  ]
}

function tangentHandles(state: NodeEditState, toScreen: ToScreen): OverlayShape[] {
  const { segments, vertices, selectedVertexIndices, hoveredHandleInfo } = state
  const selected = state.selectedHandles ?? new Set<number>()
  const visible = handleVisibleVertices(selectedVertexIndices, selected, segments)
  return segments.flatMap((segment, index) =>
    TANGENTS.flatMap((field) => {
      const owner = field === 'tangentStart' ? segment.start : segment.end
      if (!visible.has(owner) || isZero(segment[field])) return []
      const isHovered =
        hoveredHandleInfo?.segmentIndex === index && hoveredHandleInfo.tangentField === field
      let look = isHovered ? HANDLE_LOOKS.hovered : HANDLE_LOOKS.idle
      if (selected.has(vectorHandleId(index, field))) look = HANDLE_LOOKS.selected
      const vertex = vertices[owner]
      const tip = add(vertex, segment[field])
      return tangentHandle(toScreen(vertex.x, vertex.y), toScreen(tip.x, tip.y), look)
    })
  )
}

/**
 * The vector edit overlay: the path's thin outline, tangent handles of the vertices in play, and
 * every vertex. The path itself, with its live geometry, is the layer's own rendering.
 */
export function nodeEditLayer(context: OverlayContext): OverlayShape[] {
  const state = context.overlays.nodeEditState
  if (!state || state.vertices.length === 0 || !context.graph.hasNode(state.nodeId)) return []
  const toScreen = toScreenOf(context)
  const outline = vectorNetworkPathData(state, toScreen)
  return [
    { type: 'path', d: outline, stroke: PATH_GRAY, strokeWidth: 1 },
    ...tangentHandles(state, toScreen),
    ...state.vertices.map(({ x, y }, index) =>
      dot(toScreen(x, y), VERTEX_RADIUS, {
        fill: state.selectedVertexIndices.has(index) ? BLUE : WHITE,
        stroke: BLUE,
        strokeWidth: 1
      })
    )
  ]
}

// ------------------------------------------------------------------ pen

/** The segments drawn so far, each on its own, since they can branch. */
function drawnSegments({ segments, vertices }: PenState, toScreen: ToScreen): string {
  const path = pathWriter(toScreen)
  for (const segment of segments) {
    path.move(vertices[segment.start])
    follow(path, segment, segment.start, vertices)
  }
  return path.data()
}

/** The rubber band from the last vertex to the cursor, or back to the first when closing. */
function rubberBand(state: PenState, last: Vector, toScreen: ToScreen): string {
  const { vertices, dragTangent, cursorX, cursorY } = state
  const path = pathWriter(toScreen)
  if (state.pendingClose && vertices.length > 2) {
    const [first] = vertices
    path.move(last)
    if (dragTangent) path.curve(last, add(first, dragTangent), first)
    else path.line(first)
  } else if (typeof cursorX === 'number' && typeof cursorY === 'number') {
    const cursor = { x: cursorX, y: cursorY }
    path.move(last)
    if (dragTangent) path.curve(add(last, dragTangent), cursor, cursor)
    else path.line(cursor)
  }
  return path.data()
}

function penHandles(state: PenState, last: Vector, toScreen: ToScreen): OverlayShape[] {
  const { segments, vertices, dragTangent } = state
  const paint = { stroke: css(SELECTION_COLOR, CONTEXT_ALPHA), strokeWidth: 1 }
  const arm = (anchor: Vector, tangent: Vector): [OverlayShape, OverlayShape] => {
    const tip = add(anchor, tangent)
    const end = toScreen(tip.x, tip.y)
    return [
      line(toScreen(anchor.x, anchor.y), end, paint),
      dot(end, HANDLE_REACH, { fill: WHITE, ...paint })
    ]
  }
  const shapes = segments.flatMap(({ start, end, tangentStart, tangentEnd }) => [
    ...(isZero(tangentStart) ? [] : arm(vertices[start], tangentStart)),
    ...(isZero(tangentEnd) ? [] : arm(vertices[end], tangentEnd))
  ])
  if (!dragTangent) return shapes
  // While closing, the handles belong to the first vertex; otherwise to the last.
  const anchor = state.pendingClose ? vertices[0] : last
  const opposite = state.oppositeDragTangent ?? { x: -dragTangent.x, y: -dragTangent.y }
  const [pulledLine, pulledDot] = arm(anchor, dragTangent)
  const [oppositeLine, oppositeDot] = arm(anchor, opposite)
  // Both dots go over both lines.
  const lines = isZero(opposite) ? [pulledLine] : [pulledLine, oppositeLine]
  return [...shapes, ...lines, pulledDot, oppositeDot]
}

/**
 * The pen tool: committed segments in the live 2px black stroke with the thin outline over them,
 * the rubber band to the cursor, tangent handles, and vertices, the first one enlarged when the
 * next click closes the path.
 */
export function penLayer(context: OverlayContext): OverlayShape[] {
  const state = context.overlays.penState
  const last = state?.vertices.at(-1)
  if (!state || !last) return []
  const toScreen = toScreenOf(context)
  const drawn = drawnSegments(state, toScreen)
  const paths: OverlayShape[] = [
    { type: 'path', d: drawn, stroke: BLACK, strokeWidth: DRAWN_WIDTH },
    { type: 'path', d: drawn, stroke: PATH_GRAY, strokeWidth: 1 },
    { type: 'path', d: rubberBand(state, last, toScreen), stroke: PATH_GRAY, strokeWidth: 1 }
  ]
  const paint = { fill: WHITE, stroke: css(SELECTION_COLOR), strokeWidth: 1 }
  return [
    ...paths.filter((shape) => shape.type === 'path' && shape.d !== ''),
    ...penHandles(state, last, toScreen),
    ...state.vertices.map(({ x, y }, index) => {
      const boost = index === 0 && state.closingToFirst ? CLOSING_GROWTH : 0
      return dot(toScreen(x, y), VERTEX_RADIUS + boost, paint)
    })
  ]
}

// ------------------------------------------------------------------ pencil

/** The pencil's stroke as the pointer has drawn it so far, before it is smoothed into curves. */
export function pencilLayer(context: OverlayContext): OverlayShape[] {
  const stroke = context.overlays.pencilStroke ?? []
  if (stroke.length < 2) return []
  const path = pathWriter(toScreenOf(context))
  for (const [index, point] of stroke.entries()) {
    if (index === 0) path.move(point)
    else path.line(point)
  }
  // As thick as the stroke it becomes, the pencil's 2px at the current zoom.
  return [{ type: 'path', d: path.data(), stroke: BLACK, strokeWidth: 2 * context.view.zoom }]
}
