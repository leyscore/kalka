import { uniq } from 'es-toolkit/array'

import type { NodeChange } from '@kalka/kiwi/fig/codec'
import type { Fill, GeometryPath, VectorNetwork, WindingRule } from '@kalka/scene-graph'
import { copyFills } from '@kalka/scene-graph/copy'
import type { Vector } from '@kalka/scene-graph/primitives'

import { convertFills } from '../paint'
import { decodeVectorNetworkBlob, type StyleOverride } from './network'

/** An outline in a record, which has its commands among the blobs of the file. */
interface SavedPath {
  windingRule?: string
  commandsBlob?: number
  styleID?: number
}

/** The points a vector is edited by, saved at the size it was drawn at. */
interface SavedVector {
  vectorNetworkBlob?: number
  normalizedSize?: Vector
  styleOverrideTable?: StyleOverride[]
}

type FillsByStyle = ReadonlyMap<number, Fill[]>

/** Layers call a rule EVENODD that records call ODD. */
export function toKiwiWindingRule(rule: string | undefined): 'ODD' | 'NONZERO' {
  return rule === 'EVENODD' ? 'ODD' : 'NONZERO'
}

export function fromKiwiWindingRule(rule: string | undefined): WindingRule {
  return rule === 'ODD' || rule === 'EVENODD' ? 'EVENODD' : 'NONZERO'
}

function blobAt(blobs: readonly Uint8Array[], index: number | undefined): Uint8Array | undefined {
  return index === undefined ? undefined : blobs[index]
}

/**
 * Gives outlines the winding rules of the regions they are of. Outlines are saved one for each
 * region or as one for all, which can take a rule only when the regions agree on it.
 */
export function alignGeometryWindingRules(
  outlines: GeometryPath[],
  network: VectorNetwork | null
): GeometryPath[] {
  const rules = network?.regions.map(({ windingRule }) => windingRule) ?? []
  const shared = outlines.length === 1 ? uniq(rules) : rules
  if (shared.length !== outlines.length) return outlines
  return outlines.map((outline, index) => ({ ...outline, windingRule: shared[index] }))
}

/** How much a vector was stretched along an axis. A straight line has no size across it. */
function stretch(drawn: number, shown: number): number {
  return drawn > 0 && shown > 0 ? shown / drawn : 1
}

function scaleNetwork({ vertices, segments }: VectorNetwork, x: number, y: number): void {
  const scaled = (vector: Vector): Vector => ({ x: vector.x * x, y: vector.y * y })
  for (const vertex of vertices) Object.assign(vertex, scaled(vertex))
  for (const segment of segments) {
    segment.tangentStart = scaled(segment.tangentStart)
    segment.tangentEnd = scaled(segment.tangentEnd)
  }
}

/** A vector's network at the size of its layer; null without one, or when it can't be read. */
export function resolveVectorNetwork(
  { vectorData, size }: NodeChange,
  blobs: Uint8Array[]
): VectorNetwork | null {
  const { vectorNetworkBlob, normalizedSize, styleOverrideTable }: SavedVector = vectorData ?? {}
  const data = blobAt(blobs, vectorNetworkBlob)
  if (!data) return null
  try {
    const network = decodeVectorNetworkBlob(data, styleOverrideTable)
    if (normalizedSize && size) {
      const { x, y } = normalizedSize
      scaleNetwork(network, stretch(x, size.x), stretch(y, size.y))
    }
    return network
  } catch {
    return null
  }
}

/**
 * The fills that styles give to regions, by the number of the style. An empty list paints
 * nothing, while a style that is not here leaves a region the fills of its layer.
 */
export function resolveStyleOverrideFills(styles: StyleOverride[] | undefined): FillsByStyle {
  return new Map(
    styles?.flatMap(({ styleID, fillPaints }) =>
      fillPaints ? [[styleID, convertFills(fillPaints)] as const] : []
    )
  )
}

export function resolveVectorStyleOverrideFills({
  vectorData
}: Pick<NodeChange, 'vectorData'>): FillsByStyle {
  return resolveStyleOverrideFills((vectorData as SavedVector | undefined)?.styleOverrideTable)
}

/** The outlines of a record that have commands. */
export function resolveGeometryPaths(
  paths: SavedPath[] | undefined,
  blobs: Uint8Array[],
  fillsByStyle?: FillsByStyle
): GeometryPath[] {
  return (paths ?? []).flatMap(({ windingRule, commandsBlob, styleID }) => {
    const commands = blobAt(blobs, commandsBlob)
    if (!commands?.length) return []
    const fills = styleID ? fillsByStyle?.get(styleID) : undefined
    return {
      windingRule: fromKiwiWindingRule(windingRule),
      commandsBlob: commands,
      fills: fills && copyFills(fills)
    }
  })
}
