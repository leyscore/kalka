import { isEmptyObject } from 'es-toolkit/predicate'

import type { Paint } from '@kalka/kiwi/fig/codec'
import type {
  HandleMirroring,
  VectorNetwork,
  VectorRegion,
  VectorSegment,
  VectorVertex
} from '@kalka/scene-graph'
import type { Vector } from '@kalka/scene-graph/primitives'

import { convertFills } from '../paint'

/**
 * Figma's vector network blob is a run of 32-bit little-endian words, integers and floats:
 * - how many vertices, segments and regions there are;
 * - for each vertex, its style and position;
 * - for each segment, a style (always 0 here), then each end's vertex and tangent;
 * - for each region, its style and winding rule in one word, and its loops, each a count
 *   followed by the segments it goes along.
 * Styles are entries of the table saved beside the blob, 0 being none.
 */
const WORD = 4
const COUNT_WORDS = 3
const VERTEX_WORDS = 3
const SEGMENT_WORDS = 7

/** An entry of a vector's style table: what sets a vertex apart, or fills a region. */
export interface StyleOverride {
  styleID: number
  handleMirroring?: string
  strokeCap?: string
  strokeJoin?: string
  cornerRadius?: number
  fillPaints?: Paint[]
}

type VertexStyle = Pick<
  StyleOverride,
  'handleMirroring' | 'strokeCap' | 'strokeJoin' | 'cornerRadius'
>

/** Reads a blob word after word, and throws at its end. */
class WordReader {
  private at = 0
  private readonly view: DataView

  constructor(blob: Uint8Array) {
    this.view = new DataView(blob.buffer, blob.byteOffset, blob.byteLength)
  }

  integer(): number {
    const value = this.view.getUint32(this.at, true)
    this.at += WORD
    return value
  }

  point(): Vector {
    const x = this.view.getFloat32(this.at, true)
    const y = this.view.getFloat32(this.at + WORD, true)
    this.at += 2 * WORD
    return { x, y }
  }

  /** `count` items, made one by one: a damaged count runs into the blob's end, not out of memory. */
  list<T>(count: number, item: () => T): T[] {
    const items: T[] = []
    while (items.length < count) items.push(item())
    return items
  }
}

class WordWriter {
  readonly bytes: Uint8Array
  private at = 0
  private readonly view: DataView

  constructor(words: number) {
    this.bytes = new Uint8Array(words * WORD)
    this.view = new DataView(this.bytes.buffer)
  }

  integer(value: number): void {
    this.view.setUint32(this.at, value, true)
    this.at += WORD
  }

  point({ x, y }: Vector): void {
    this.view.setFloat32(this.at, x, true)
    this.view.setFloat32(this.at + WORD, y, true)
    this.at += 2 * WORD
  }
}

function readVertex(blob: WordReader, styles: ReadonlyMap<number, StyleOverride>): VectorVertex {
  const { handleMirroring, strokeCap, strokeJoin, cornerRadius } = styles.get(blob.integer()) ?? {}
  const vertex: VectorVertex = {
    ...blob.point(),
    handleMirroring: (handleMirroring ?? 'NONE') as HandleMirroring
  }
  if (strokeCap) vertex.strokeCap = strokeCap
  if (strokeJoin) vertex.strokeJoin = strokeJoin
  if (cornerRadius !== undefined) vertex.cornerRadius = cornerRadius
  return vertex
}

function readSegment(blob: WordReader): VectorSegment {
  blob.integer()
  const start = blob.integer()
  const tangentStart = blob.point()
  const end = blob.integer()
  return { start, end, tangentStart, tangentEnd: blob.point() }
}

/** A region's lowest bit is its winding rule, and the others its style, which holds its paints. */
function readRegion(blob: WordReader, styles: ReadonlyMap<number, StyleOverride>): VectorRegion {
  const word = blob.integer()
  const loops = blob.list(blob.integer(), () => blob.list(blob.integer(), () => blob.integer()))
  const region: VectorRegion = { windingRule: word % 2 === 1 ? 'NONZERO' : 'EVENODD', loops }
  const paints = styles.get(word >>> 1)?.fillPaints
  return paints ? { ...region, fills: convertFills(paints) } : region
}

export function decodeVectorNetworkBlob(
  data: Uint8Array,
  styleOverrideTable: StyleOverride[] = []
): VectorNetwork {
  const styles = new Map(styleOverrideTable.map((style) => [style.styleID, style]))
  const blob = new WordReader(data)
  const [vertices, segments, regions] = blob.list(COUNT_WORDS, () => blob.integer())
  return {
    vertices: blob.list(vertices, () => readVertex(blob, styles)),
    segments: blob.list(segments, () => readSegment(blob)),
    regions: blob.list(regions, () => readRegion(blob, styles))
  }
}

/** What a vertex has of its own, or undefined for a plain one, which needs no style. */
function vertexStyle(vertex: VectorVertex): VertexStyle | undefined {
  const { handleMirroring = 'NONE', strokeCap, strokeJoin, cornerRadius } = vertex
  const style: VertexStyle = {}
  if (handleMirroring !== 'NONE') style.handleMirroring = handleMirroring
  if (strokeCap) style.strokeCap = strokeCap
  if (strokeJoin) style.strokeJoin = strokeJoin
  if (cornerRadius !== undefined) style.cornerRadius = cornerRadius
  return isEmptyObject(style) ? undefined : style
}

/** The styles a network's vertices use, each once, and the ID of each by its content. */
export function buildStyleOverrideTable(network: VectorNetwork): {
  table: StyleOverride[]
  styleToId: Map<string, number>
} {
  const table: StyleOverride[] = []
  const styleToId = new Map<string, number>()
  for (const vertex of network.vertices) {
    const style = vertexStyle(vertex)
    const content = JSON.stringify(style)
    if (!style || styleToId.has(content)) continue
    const styleID = table.length + 1
    styleToId.set(content, styleID)
    table.push({ styleID, ...style })
  }
  return { table, styleToId }
}

/**
 * Writes a network as a blob, with the vertex styles of `buildStyleOverrideTable`. `regionStyleIds`
 * holds the style that fills each region, from which Figma paints it again once it is edited.
 */
export function encodeVectorNetworkBlob(
  { vertices, segments, regions }: VectorNetwork,
  styleToId: ReadonlyMap<string, number> = new Map(),
  regionStyleIds: readonly number[] = []
): Uint8Array {
  let words = COUNT_WORDS + vertices.length * VERTEX_WORDS + segments.length * SEGMENT_WORDS
  for (const { loops } of regions) {
    words += 2
    for (const loop of loops) words += 1 + loop.length
  }

  const blob = new WordWriter(words)
  for (const items of [vertices, segments, regions]) blob.integer(items.length)
  for (const vertex of vertices) {
    const style = styleToId.size > 0 ? vertexStyle(vertex) : undefined
    blob.integer((style && styleToId.get(JSON.stringify(style))) ?? 0)
    blob.point(vertex)
  }
  for (const { start, end, tangentStart, tangentEnd } of segments) {
    blob.integer(0)
    blob.integer(start)
    blob.point(tangentStart)
    blob.integer(end)
    blob.point(tangentEnd)
  }
  for (const [index, { windingRule, loops }] of regions.entries()) {
    const style = regionStyleIds.at(index) ?? 0
    blob.integer(style * 2 + (windingRule === 'EVENODD' ? 0 : 1))
    blob.integer(loops.length)
    for (const loop of loops) {
      blob.integer(loop.length)
      for (const segment of loop) blob.integer(segment)
    }
  }
  return blob.bytes
}
