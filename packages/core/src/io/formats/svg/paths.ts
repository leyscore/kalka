import type { Vector, VectorNetwork, VectorSegment } from '@kalka/scene-graph'

/** How many decimals path data keeps; null writes every number in full. */
type Precision = number | null

export function round(value: number, decimals = 2): number {
  const scale = 10 ** decimals
  return Math.round(value * scale) / scale
}

function written(value: number, precision: Precision): number {
  return precision === null ? value : round(value, precision)
}

/** `x y`, as path data writes a point. */
function pair({ x, y }: Vector, precision: Precision): string {
  return `${written(x, precision)} ${written(y, precision)}`
}

// --- Saved geometry ---

/**
 * The commands of a geometry blob by the byte that starts each, with how many little-endian
 * floats follow it: close, move, line, quadratic, and cubic.
 */
const BLOB_COMMANDS = [
  { letter: 'Z', floats: 0 },
  { letter: 'M', floats: 2 },
  { letter: 'L', floats: 2 },
  { letter: 'Q', floats: 4 },
  { letter: 'C', floats: 6 }
] as const

const FLOAT_BYTES = 4

/** A geometry blob as path data, up to the first command that is not one of the five. */
export function geometryBlobToSVGPath(blob: Uint8Array, decimals: Precision = 2): string {
  const view = new DataView(blob.buffer, blob.byteOffset, blob.byteLength)
  let path = ''
  let at = 0
  while (at < blob.length) {
    const command = BLOB_COMMANDS.at(blob[at])
    if (!command) break
    at += 1
    // Figma's glyph outlines start by closing nothing, and SVG rejects a path that does not
    // start with a move.
    if (command.floats === 0 && path === '') continue
    path += command.letter
    for (let index = 0; index < command.floats; index++) {
      if (index > 0) path += ' '
      path += written(view.getFloat32(at, true), decimals)
      at += FLOAT_BYTES
    }
  }
  return path
}

// --- Vector networks ---

/** A tangent shorter than this on both axes leaves its end of the segment straight. */
const STRAIGHT_TANGENT = 0.001

const isStraight = (tangent: Vector) =>
  Math.abs(tangent.x) < STRAIGHT_TANGENT && Math.abs(tangent.y) < STRAIGHT_TANGENT

const plus = (point: Vector, by: Vector): Vector => ({ x: point.x + by.x, y: point.y + by.y })
const minus = (point: Vector, by: Vector): Vector => ({ x: point.x - by.x, y: point.y - by.y })

const touches = (segment: VectorSegment, vertex: number) =>
  segment.start === vertex || segment.end === vertex

/** One segment drawn from the pen, which is at its start, or at its end when `reversed`. */
function segmentPath(
  { vertices }: VectorNetwork,
  segment: VectorSegment,
  reversed: boolean,
  precision: Precision
): string {
  const { start, end, tangentStart, tangentEnd } = segment
  const to = vertices[reversed ? start : end]
  if (isStraight(tangentStart) && isStraight(tangentEnd)) return `L${pair(to, precision)}`
  const from = vertices[reversed ? end : start]
  const controls = reversed
    ? [minus(from, tangentEnd), minus(to, tangentStart)]
    : [plus(from, tangentStart), plus(to, tangentEnd)]
  return `C${[...controls, to].map((point) => pair(point, precision)).join(' ')}`
}

/**
 * Segments drawn one after another, each turned to go on from where the last one ended. One that
 * does not touch the last starts a new subpath, and a chain that comes back to where it started
 * without such a break is closed.
 */
function chainPath(network: VectorNetwork, chain: readonly number[], precision: Precision): string {
  if (chain.length === 0) return ''
  const segments = chain.map((index) => network.segments[index])
  const [head, next] = segments
  // The chain starts at the end of its first segment that the second one does not go on from.
  const startsReversed =
    segments.length > 1 && touches(next, head.start) && !touches(next, head.end)
  const origin = startsReversed ? head.end : head.start
  const moveTo = (vertex: number) => `M${pair(network.vertices[vertex], precision)}`

  let path = moveTo(origin)
  let pen = origin
  let broken = false
  for (const segment of segments) {
    if (!touches(segment, pen)) {
      broken = true
      pen = segment.start
      path += moveTo(pen)
    }
    const reversed = segment.start !== pen
    path += segmentPath(network, segment, reversed, precision)
    pen = reversed ? segment.start : segment.end
  }
  return !broken && pen === origin ? `${path}Z` : path
}

/** Every segment of a network once, gathered into the longest runs that connect end to end. */
function connectedChains({ segments }: VectorNetwork): number[][] {
  const atVertex = new Map<number, number[]>()
  for (const [index, { start, end }] of segments.entries()) {
    for (const vertex of [start, end]) {
      const incident = atVertex.get(vertex)
      if (incident) incident.push(index)
      else atVertex.set(vertex, [index])
    }
  }

  const drawn = new Set<number>()
  /** The run that leaves `vertex` through segments not drawn yet. */
  const follow = (vertex: number): number[] => {
    const run: number[] = []
    for (let at = vertex; ;) {
      const index = atVertex.get(at)?.find((candidate) => !drawn.has(candidate))
      if (index === undefined) return run
      drawn.add(index)
      run.push(index)
      const { start, end } = segments[index]
      at = start === at ? end : start
    }
  }

  const chains: number[][] = []
  for (const [index, { start, end }] of segments.entries()) {
    if (drawn.has(index)) continue
    drawn.add(index)
    const before = follow(start).reverse()
    chains.push([...before, index, ...follow(end)])
  }
  return chains
}

/** Path data for the segments beside the regions of a network, which enclose nothing. */
export function looseSegmentsToSVGPath(network: VectorNetwork, decimals: Precision = 2): string {
  const enclosing = new Set(network.regions.flatMap(({ loops }) => loops.flat()))
  if (enclosing.size === 0) return ''
  const segments = network.segments.filter((_, index) => !enclosing.has(index))
  return vectorNetworkToSVGPaths({ ...network, segments, regions: [] }, decimals).join('')
}

/** Path data for each region of a network, or for all its segments when nothing is enclosed. */
export function vectorNetworkToSVGPaths(network: VectorNetwork, decimals: Precision = 2): string[] {
  const joined = (chains: readonly number[][]) =>
    chains.map((chain) => chainPath(network, chain, decimals)).join('')
  if (network.regions.length > 0) return network.regions.map(({ loops }) => joined(loops))
  const outline = joined(connectedChains(network))
  return outline === '' ? [] : [outline]
}
