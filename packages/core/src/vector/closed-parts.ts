import { compact, partition, sumBy } from 'es-toolkit'

import type { GeometryPath, SceneNode, VectorNetwork, VectorSegment } from '@kalka/scene-graph'
import { geometryCommandCoordCount } from '@kalka/scene-graph/geometry'

import { openOutline, regionFillGeometry } from './fill-geometry'
import { closedSegments, segmentsAtVertices } from './parts'
import { reversedSegment } from './segment'

/** What a stroke runs along: outlines that enclose something, which have two sides, and the rest. */
export interface StrokeParts {
  closed: GeometryPath[]
  open: GeometryPath[]
}

/** The parts, and what the fill covers: the same loops, with the same ones for holes. */
export interface FilledParts extends StrokeParts {
  fill: readonly GeometryPath[]
}

const CLOSE = 0
const MOVE = 1
const BYTES_PER_POINT = 8

// --- Networks ---

/** Segments that connect end to end, and the points they pass, one more than there are segments. */
interface Walk {
  segments: number[]
  points: number[]
}

type Segments = VectorNetwork['segments']

/** What follows segments from a point, each at most once. */
function walker(segments: Segments) {
  const atVertex = segmentsAtVertices(segments)
  const drawn = new Set<number>()
  /** The walk that leaves `vertex` through segments not drawn yet. */
  const follow = (vertex: number, choose = (left: number[], _at: number) => left.at(0)): Walk => {
    const walk: Walk = { segments: [], points: [vertex] }
    for (let at = vertex; ;) {
      const left = atVertex.get(at)?.filter((candidate) => !drawn.has(candidate)) ?? []
      const index = choose(left, at)
      if (index === undefined) return walk
      drawn.add(index)
      const { start, end } = segments[index]
      at = start === at ? end : start
      walk.segments.push(index)
      walk.points.push(at)
    }
  }
  return { drawn, follow }
}

/** Every segment once, gathered into the longest walks. */
function connectedWalks(segments: Segments): Walk[] {
  const { drawn, follow } = walker(segments)
  const walks: Walk[] = []
  for (const [index, { start, end }] of segments.entries()) {
    if (drawn.has(index)) continue
    drawn.add(index)
    const before = follow(start)
    const after = follow(end)
    walks.push({
      segments: [...before.segments.reverse(), index, ...after.segments],
      points: [...before.points.reverse(), ...after.points]
    })
  }
  return walks
}

/** Round trips along segments that closed outlines are made of, from start to end where possible. */
function roundWalks(segments: Segments): Walk[] {
  const { drawn, follow } = walker(segments)
  const forward = (left: number[], at: number) =>
    left.find((index) => segments[index].start === at) ?? left.at(0)
  const walks: Walk[] = []
  for (const [index, { end }] of segments.entries()) {
    while (!drawn.has(index)) walks.push(follow(end, forward))
  }
  return walks
}

/** Segments turned the way the walks pass them. */
function turned(segments: Segments, walks: readonly Walk[]): VectorSegment[] {
  const along = [...segments]
  for (const walk of walks) {
    for (const [step, index] of walk.segments.entries()) {
      if (segments[index].start !== walk.points[step])
        along[index] = reversedSegment(segments[index])
    }
  }
  return along
}

/** A region's loop as a walk back to its start, from whichever end of its first segment gives one. */
function regionWalk(segments: Segments, loop: readonly number[]): Walk | undefined {
  const { start, end } = segments[loop[0]]
  for (const first of [start, end]) {
    const points = [first]
    for (const index of loop) {
      const at = points[points.length - 1]
      const { start: from, end: to } = segments[index]
      if (from !== at && to !== at) break
      points.push(from === at ? to : from)
    }
    const walk = { segments: [...loop], points }
    if (points.length > loop.length && returns(walk)) return walk
  }
  return undefined
}

/** Every segment of a network once, gathered into the longest runs that connect end to end. */
export function connectedChains({ segments }: Pick<VectorNetwork, 'segments'>): number[][] {
  return connectedWalks(segments).map((walk) => walk.segments)
}

/** A walk that returns to its start as loops that pass each of their points once. */
function simpleLoops({ segments, points }: Walk): Walk[] {
  const loops: Walk[] = []
  const pending: Walk = { segments: [], points: points.slice(0, 1) }
  const places = new Map([[points[0], 0]])
  for (const [step, index] of segments.entries()) {
    const point = points[step + 1]
    pending.segments.push(index)
    const place = places.get(point)
    if (place === undefined) {
      places.set(point, pending.points.length)
      pending.points.push(point)
      continue
    }
    const passed = pending.points.splice(place + 1)
    for (const left of passed) places.delete(left)
    loops.push({ segments: pending.segments.splice(place), points: [point, ...passed, point] })
  }
  return loops
}

const returns = ({ points }: Walk) => points[0] === points.at(-1)

/**
 * Walks as a network in which none touches another or itself, each segment turned the way it is
 * walked. Drawing them then has one order and one direction to find.
 */
function untangled({ vertices, segments: given }: VectorNetwork, walks: readonly Walk[]) {
  const segments = turned(given, walks)
  const apart: VectorNetwork = { vertices: [], segments: [], regions: [] }
  const chains = walks.map((walk) => {
    const first = apart.vertices.length
    const points = returns(walk) ? walk.points.slice(0, -1) : walk.points
    for (const point of points) apart.vertices.push(vertices[point])
    return walk.segments.map((index, step) => {
      const end = first + ((step + 1) % points.length)
      return apart.segments.push({ ...segments[index], start: first + step, end }) - 1
    })
  })
  return { apart, chains }
}

/** Walks that return to their start as one outline, as they are filled: one may be a hole. */
function loopsOutline(
  network: VectorNetwork,
  walks: readonly Walk[],
  windingRule: GeometryPath['windingRule']
): GeometryPath[] {
  if (walks.length === 0) return []
  const { apart, chains } = untangled(network, walks)
  return regionFillGeometry({ ...apart, regions: [{ windingRule, loops: chains }] })
}

/** The outline of each region. One whose loops do not hold together is drawn as its fill is. */
function regionOutlines(network: VectorNetwork): GeometryPath[] {
  return network.regions.flatMap((region) => {
    const loops = region.loops.filter((loop) => loop.length > 0)
    const walks = compact(loops.map((loop) => regionWalk(network.segments, loop)))
    return walks.length === loops.length
      ? loopsOutline(network, walks, region.windingRule)
      : regionFillGeometry({ ...network, regions: [{ windingRule: region.windingRule, loops }] })
  })
}

/** Segments as one outline of the longest walks, those closed that return to their start. */
function outlineOf(network: VectorNetwork): GeometryPath[] {
  const [round, loose] = partition(connectedWalks(network.segments), returns)
  const outlines = blobsOf(loopsOutline(network, round, 'NONZERO'))
  if (loose.length > 0) outlines.push(openOutline(untangled(network, loose).apart))
  return joined('NONZERO', outlines)
}

/**
 * Open segments that no longer meet where they touch a loop. A fill joins the ends of an open path
 * with a line, which for two tails of a loop would run across it.
 */
function cutAtLoops({ vertices, segments }: VectorNetwork, loops: Segments): VectorNetwork {
  const onLoops = new Set(loops.flatMap(({ start, end }) => [start, end]))
  const points = [...vertices]
  const own = (vertex: number) => (onLoops.has(vertex) ? points.push(vertices[vertex]) - 1 : vertex)
  const cut = segments.map((segment) => ({
    ...segment,
    start: own(segment.start),
    end: own(segment.end)
  }))
  return { vertices: points, segments: cut, regions: [] }
}

function networkParts(network: VectorNetwork, saved: readonly GeometryPath[]): FilledParts {
  const { vertices, regions } = network
  const enclosing = new Set(regions.flatMap(({ loops }) => loops.flat()))
  const beside = network.segments.filter((_, index) => !enclosing.has(index))
  const closing = closedSegments({ vertices, segments: beside })
  const part = (segments: VectorSegment[]): VectorNetwork => ({ vertices, segments, regions: [] })

  // Which way a loop goes decides which one is a hole, so the stroke's go the way the fill does.
  const along = turned(beside, connectedWalks(beside))
  const round = along.filter((_, index) => closing.has(beside[index]))
  const open = part(beside.filter((segment) => !closing.has(segment)))
  const loops = roundWalks(round).flatMap(simpleLoops)

  // A saved outline has the rounded corners that the regions lack.
  const kept = regions.length > 0 ? saved.flatMap(closedOutline) : []
  const filled = kept.length > 0 ? kept : regionOutlines(network)
  const windingRule = (regions.length === 0 && saved.at(0)?.windingRule) || 'NONZERO'
  const closedLoops = loopsOutline(part(round), loops, windingRule)

  const parts = { closed: [...filled, ...closedLoops], open: outlineOf(open) }
  if (saved.length > 0) return { ...parts, fill: saved }
  if (regions.length > 0) return { ...parts, fill: filled }
  // Without loops there is nothing to cut the open part at.
  const loose = round.length === 0 ? parts.open : outlineOf(cutAtLoops(open, round))
  return { ...parts, fill: joined('NONZERO', blobsOf([...closedLoops, ...loose])) }
}

// --- Saved outlines ---

interface Subpath {
  bytes: Uint8Array
  /** Whether it goes back to its start, with a command that closes it or without. */
  isClosed: boolean
  /** Whether it goes anywhere from its first point. */
  isDrawn: boolean
  endsInClose: boolean
}

/** The subpaths of a saved outline, up to a command that is cut off or unknown. */
function subpathsOf(blob: Uint8Array): Subpath[] {
  const view = new DataView(blob.buffer, blob.byteOffset, blob.byteLength)
  const pointBefore = (end: number) => [
    view.getFloat32(end - BYTES_PER_POINT, true),
    view.getFloat32(end - BYTES_PER_POINT / 2, true)
  ]
  const found: Subpath[] = []
  let start = 0
  let first: number[] = []
  for (let at = 0; at < blob.length;) {
    const command = blob[at]
    const points = geometryCommandCoordCount(command)
    const end = at + 1 + (points ?? 0) * BYTES_PER_POINT
    if (points === null || end > blob.length) break
    at = end
    if (command === MOVE) {
      start = end - 1 - BYTES_PER_POINT
      first = pointBefore(end)
      const bytes = blob.subarray(start, end)
      found.push({ bytes, isClosed: false, isDrawn: false, endsInClose: false })
      continue
    }
    const current = found.at(-1)
    // Figma's outlines may start by closing nothing.
    if (!current) continue
    current.bytes = blob.subarray(start, end)
    current.isDrawn = true
    current.endsInClose = command === CLOSE
    const [x, y] = command === CLOSE ? first : pointBefore(end)
    current.isClosed = x === first[0] && y === first[1]
  }
  return found
}

const blobsOf = (outlines: readonly GeometryPath[]) =>
  outlines.map(({ commandsBlob }) => commandsBlob)

function joined(windingRule: GeometryPath['windingRule'], parts: Uint8Array[]): GeometryPath[] {
  if (parts.length === 0) return []
  const commandsBlob = new Uint8Array(sumBy(parts, ({ length }) => length))
  let at = 0
  for (const part of parts) {
    commandsBlob.set(part, at)
    at += part.length
  }
  return [{ windingRule, commandsBlob }]
}

function ended({ bytes, endsInClose }: Subpath): Uint8Array {
  if (endsInClose) return bytes
  const closed = new Uint8Array(bytes.length + 1)
  closed.set(bytes)
  closed[bytes.length] = CLOSE
  return closed
}

/** A saved outline of regions, which are closed whether or not a command says so. */
function closedOutline({ windingRule, commandsBlob }: GeometryPath): GeometryPath[] {
  const drawn = subpathsOf(commandsBlob).filter(({ isDrawn }) => isDrawn)
  return joined(windingRule, drawn.map(ended))
}

/** One saved outline as its closed and its open subpaths, each closed one ending in a close. */
function outlineParts({ windingRule, commandsBlob }: GeometryPath): StrokeParts {
  const [closed, open] = partition(subpathsOf(commandsBlob), ({ isClosed }) => isClosed)
  return {
    closed: joined(windingRule, closed.map(ended)),
    open: joined(
      windingRule,
      open.map(({ bytes }) => bytes)
    )
  }
}

/**
 * The closed and the open part of a vector. A region is closed, and so are the loops among the other
 * segments; without a path, what the file saved of the fill tells.
 */
export function strokeParts({
  vectorNetwork,
  fillGeometry
}: Pick<SceneNode, 'vectorNetwork' | 'fillGeometry'>): FilledParts {
  if (vectorNetwork && vectorNetwork.segments.length > 0)
    return networkParts(vectorNetwork, fillGeometry)
  const parts = fillGeometry.map(outlineParts)
  return {
    closed: parts.flatMap(({ closed }) => closed),
    open: parts.flatMap(({ open }) => open),
    fill: fillGeometry
  }
}
