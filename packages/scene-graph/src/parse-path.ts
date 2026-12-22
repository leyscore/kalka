import svgpath from 'svgpath'

import type { Vector } from './primitives'
import type { VectorNetwork, VectorSegment, VectorVertex, WindingRule } from './types'

export type VectorPathWindingRule = WindingRule | 'NONE'
export type SVGPathParseResult = { ok: true; network: VectorNetwork } | { ok: false; error: string }

/** The commands that Figma's VectorPath takes, all of them absolute. */
const PLUGIN_COMMANDS: ReadonlySet<string> = new Set(['M', 'L', 'Q', 'C', 'Z'])

/** How far from its start a subpath may end and still count as closed. */
const CLOSING_GAP = 0.001

interface SubPath {
  start: Vector
  segments: number[]
  isClosed: boolean
}

function minus(point: Vector, origin: Vector): Vector {
  return { x: point.x - origin.x, y: point.y - origin.y }
}

/** The handle that a curve's end takes to follow a quadratic: two thirds of the way to its own. */
function towards(end: Vector, control: Vector): Vector {
  return {
    x: end.x + (2 / 3) * (control.x - end.x),
    y: end.y + (2 / 3) * (control.y - end.y)
  }
}

/** Draws a path into a network, where every visit to a place is one and the same vertex. */
class NetworkPen {
  readonly vertices: VectorVertex[] = []
  readonly segments: VectorSegment[] = []
  readonly subPaths: SubPath[] = []
  private readonly vertexByPlace = new Map<string, number>()
  private at: Vector = { x: 0, y: 0 }

  private vertexAt({ x, y }: Vector): number {
    const place = `${x},${y}`
    const known = this.vertexByPlace.get(place)
    if (known !== undefined) return known
    this.vertexByPlace.set(place, this.vertices.length)
    return this.vertices.push({ x, y }) - 1
  }

  moveTo(point: Vector): void {
    const { x, y } = this.vertices[this.vertexAt(point)]
    this.at = point
    this.subPaths.push({ start: { x, y }, segments: [], isClosed: false })
  }

  curveTo(leaving: Vector, arriving: Vector, end: Vector): void {
    const start = this.vertexAt(this.at)
    this.subPaths.at(-1)?.segments.push(this.segments.length)
    this.segments.push({
      start,
      end: this.vertexAt(end),
      tangentStart: minus(leaving, this.at),
      tangentEnd: minus(arriving, end)
    })
    this.at = end
  }

  lineTo(end: Vector): void {
    this.curveTo(this.at, end, end)
  }

  lineToX(x: number): void {
    this.lineTo({ x, y: this.at.y })
  }

  lineToY(y: number): void {
    this.lineTo({ x: this.at.x, y })
  }

  quadraticTo(control: Vector, end: Vector): void {
    this.curveTo(towards(this.at, control), towards(end, control), end)
  }

  close(): void {
    const subPath = this.subPaths.at(-1)
    if (!subPath) return
    const gap = minus(this.at, subPath.start)
    if (Math.max(Math.abs(gap.x), Math.abs(gap.y)) > CLOSING_GAP) this.lineTo(subPath.start)
    subPath.isClosed = true
    this.at = subPath.start
  }
}

/** Draws every command; relative ones, arcs and smooth curves become plain ones first. */
function draw(path: ReturnType<typeof svgpath>): NetworkPen {
  const pen = new NetworkPen()
  path
    .abs()
    .unshort()
    .unarc()
    .iterate((segment) => {
      switch (segment[0]) {
        case 'M':
          pen.moveTo({ x: segment[1], y: segment[2] })
          break
        case 'L':
          pen.lineTo({ x: segment[1], y: segment[2] })
          break
        case 'H':
          pen.lineToX(segment[1])
          break
        case 'V':
          pen.lineToY(segment[1])
          break
        case 'Q':
          pen.quadraticTo({ x: segment[1], y: segment[2] }, { x: segment[3], y: segment[4] })
          break
        case 'C':
          pen.curveTo(
            { x: segment[1], y: segment[2] },
            { x: segment[3], y: segment[4] },
            { x: segment[5], y: segment[6] }
          )
          break
        case 'Z':
        case 'z':
          pen.close()
          break
        default:
      }
    })
  return pen
}

/** One region holds every filled subpath, so that the fill rule cuts holes between them. */
function toNetwork(
  { vertices, segments, subPaths }: NetworkPen,
  windingRule: VectorPathWindingRule,
  fillsOpenSubPaths: boolean
): VectorNetwork {
  const loops = subPaths
    .filter((subPath) => subPath.segments.length > 0 && (subPath.isClosed || fillsOpenSubPaths))
    .map((subPath) => subPath.segments)
  const isFilled = windingRule !== 'NONE' && loops.length > 0
  return { vertices, segments, regions: isFilled ? [{ windingRule, loops }] : [] }
}

function readPath(d: string) {
  const path = svgpath(d)
  const error = 'err' in path && typeof path.err === 'string' ? path.err : ''
  return { path, error }
}

/**
 * Reads the `d` of an SVG path; one that cannot be read gives an empty network.
 *
 * Only closed subpaths are filled, unless `includeOpenRegions` is set. SVG itself fills an open one
 * as if it were closed: ask for it when the path has a fill, or a hole cut between an open subpath
 * and a closed one is lost.
 */
export function parseSVGPath(
  d: string,
  windingRule: WindingRule = 'NONZERO',
  options: { includeOpenRegions?: boolean } = {}
): VectorNetwork {
  const { path, error } = readPath(d)
  if (error) return { vertices: [], segments: [], regions: [] }
  return toNetwork(draw(path), windingRule, options.includeOpenRegions ?? false)
}

/** Reads the path of a plugin, and refuses the commands that Figma refuses. */
export function parsePluginVectorPath(
  d: string,
  windingRule: VectorPathWindingRule
): SVGPathParseResult {
  const { path, error } = readPath(d)
  if (error) return { ok: false, error }
  const refused: string[] = []
  path.iterate(([command]) => {
    if (!PLUGIN_COMMANDS.has(command)) refused.push(command)
  })
  if (refused.length > 0) return { ok: false, error: `Unsupported path command ${refused[0]}` }
  return { ok: true, network: toNetwork(draw(path), windingRule, true) }
}
