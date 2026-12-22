import { uniq } from 'es-toolkit/array'
import { omitBy, pick } from 'es-toolkit/object'
import { isUndefined } from 'es-toolkit/predicate'

import {
  mergeVectorNetworks,
  normalizeVectorNetwork,
  transformVectorNetwork,
  validateVectorNetwork,
  type Fill,
  type GeometryPath,
  type HandleMirroring,
  type SceneNode,
  type VectorNetwork,
  type VectorSegment,
  type VectorVertex,
  type WindingRule
} from '@kalka/scene-graph'
import { copyFills } from '@kalka/scene-graph/copy'
import { parsePluginVectorPath } from '@kalka/scene-graph/parse-path'
import type { Vector } from '@kalka/scene-graph/primitives'

import type { LayerHandle } from '#core/figma-api/layer'
import type { MethodTable, PropertyTable, Writable } from '#core/figma-api/property'
import { geometryBlobToSVGPath, vectorNetworkToSVGPaths } from '#core/io/formats/svg/paths'
import { computeAccurateBounds } from '#core/vector/curve-math'
import { regenerateFillGeometry } from '#core/vector/fill-geometry'

import { MIXED } from './look'

/** One path of a vector: SVG data, and how it fills, `NONE` when it does not. */
export interface FigmaVectorPath {
  readonly data: string
  readonly windingRule: WindingRule | 'NONE'
}

type FigmaVectorRegion = {
  readonly windingRule: WindingRule
  /** The segments around the region, a loop for its edge and one for each hole. */
  readonly loops: ReadonlyArray<readonly number[]>
  /** The shared style of the region's own paints. */
  readonly fillStyleId?: string
  /** The region's own paints, in place of the layer's. */
  readonly fills?: readonly Fill[]
}

type Tangents = 'tangentStart' | 'tangentEnd'

export interface FigmaVectorNetwork {
  readonly vertices: readonly VectorVertex[]
  /** A side left out is straight. */
  readonly segments: ReadonlyArray<
    Omit<VectorSegment, Tangents> & Partial<Pick<VectorSegment, Tangents>>
  >
  readonly regions?: readonly FigmaVectorRegion[]
}

const nothing = (): VectorNetwork => ({ vertices: [], segments: [], regions: [] })

/** Files hold networks without regions, which the type does not tell. */
const regionsOf = (network: Partial<VectorNetwork>) => network.regions ?? []

const FILL_RULES: ReadonlySet<unknown> = new Set(['NONZERO', 'EVENODD', 'NONE'])

/** The network one given path draws, checked first because scripts are not. */
function networkOfPath(path: Partial<FigmaVectorPath> | null, at: number): VectorNetwork {
  const { data, windingRule } = path ?? {}
  if (typeof data !== 'string') throw new TypeError(`vectorPaths[${at}].data must be a string`)
  if (!windingRule || !FILL_RULES.has(windingRule)) {
    throw new TypeError(`vectorPaths[${at}].windingRule is invalid`)
  }
  const drawing = parsePluginVectorPath(data, windingRule)
  if (drawing.ok) return drawing.network
  throw new TypeError(`Invalid vector path: ${drawing.error}`)
}

/**
 * Makes `network` the drawing of a layer. Networks start at their layer's corner, so the layer
 * moves and sizes to the drawing, and one without a point has no size.
 */
function draw(layer: LayerHandle, network: VectorNetwork, regions: GeometryPath[] = []): void {
  const { x, y } = layer.node
  const isEmpty = network.vertices.length === 0
  const bounds = isEmpty ? { x: 0, y: 0, width: 0, height: 0 } : computeAccurateBounds(network)
  const vectorNetwork = isEmpty
    ? nothing()
    : transformVectorNetwork([1, 0, -bounds.x, 0, 1, -bounds.y, 0, 0, 1], network)
  layer.change({
    x: x + bounds.x,
    y: y + bounds.y,
    width: bounds.width,
    height: bounds.height,
    vectorNetwork,
    fillGeometry: regions.length > 0 ? regenerateFillGeometry(vectorNetwork, regions) : [],
    strokeGeometry: []
  })
}

function requireRegionPaints(regions: readonly FigmaVectorRegion[]): void {
  for (const [at, { fills, fillStyleId }] of regions.entries()) {
    const region = `vectorNetwork.regions[${at}]`
    if (fills !== undefined && !Array.isArray(fills)) {
      throw new TypeError(`${region}.fills must be an array`)
    }
    if (fillStyleId !== undefined && typeof fillStyleId !== 'string') {
      throw new TypeError(`${region}.fillStyleId must be a string`)
    }
  }
}

/** The shapes that hold regions' own paints, none when every region takes the layer's. */
function paintedRegions(regions: readonly FigmaVectorRegion[]): GeometryPath[] {
  const painted = regions.some(({ fills, fillStyleId }) => (fills ?? fillStyleId) !== undefined)
  return (painted ? regions : []).map(({ windingRule, fills = [], fillStyleId = '' }) => ({
    windingRule,
    commandsBlob: new Uint8Array(),
    fills: copyFills([...fills]),
    fillStyleId
  }))
}

/** A curve handle, at the point itself when a script leaves it out. */
const handle = (given?: Partial<Vector>): Vector => ({ x: given?.x ?? 0, y: given?.y ?? 0 })

/** Draws a network as scripts give it; one that is refused leaves the layer as it was. */
function drawNetwork(layer: LayerHandle, given: FigmaVectorNetwork, setter: string | null): void {
  const problems = validateVectorNetwork(given)
  if (problems.length > 0) throw new TypeError(`Invalid vectorNetwork: ${problems.join('; ')}`)
  const { vertices, segments, regions = [] } = given
  requireRegionPaints(regions)
  const network = normalizeVectorNetwork({
    vertices: vertices.map((vertex) => ({ ...vertex })),
    segments: segments.map((segment) => ({
      ...segment,
      tangentStart: handle(segment.tangentStart),
      tangentEnd: handle(segment.tangentEnd)
    })),
    regions: regions.map(({ windingRule, loops }) => ({
      windingRule,
      loops: loops.map((loop) => [...loop])
    }))
  })
  const painted = paintedRegions(regions)
  // A vector inside an instance draws its component's path, which Figma refuses to override.
  layer.claim('vector-data', setter)
  draw(layer, network, painted)
}

/** The paths of a network: one for each region, and one for the segments around none. */
function pathsOfNetwork(network: VectorNetwork): FigmaVectorPath[] {
  const regions = regionsOf(network)
  if (regions.length === 0) {
    const open = vectorNetworkToSVGPaths({ ...network, regions }, null)
    return open.map((data) => ({ windingRule: 'NONE', data }))
  }
  const around = new Set(regions.flatMap(({ loops }) => loops.flat()))
  const loose = network.segments.filter((_segment, at) => !around.has(at))
  const parts = [
    ...regions.map((region) => ({
      windingRule: region.windingRule,
      drawing: { ...network, regions: [region] }
    })),
    ...(loose.length > 0
      ? [{ windingRule: 'NONE' as const, drawing: { ...network, segments: loose, regions: [] } }]
      : [])
  ]
  return parts.flatMap(({ windingRule, drawing }) => {
    const data = vectorNetworkToSVGPaths(drawing, null).at(0)
    return data ? { windingRule, data } : []
  })
}

const vectorPaths: Writable<readonly FigmaVectorPath[]> = {
  get({ node: { vectorNetwork, fillGeometry } }) {
    const paths = vectorNetwork?.segments.length
      ? pathsOfNetwork(vectorNetwork)
      : fillGeometry.map(({ windingRule, commandsBlob }) => ({
          windingRule,
          data: geometryBlobToSVGPath(commandsBlob, null)
        }))
    return Object.freeze(paths.map((path) => Object.freeze(path)))
  },
  set(layer, paths) {
    if (!Array.isArray(paths)) throw new TypeError('vectorPaths must be an array')
    const networks = Array.from(paths, networkOfPath).filter(({ segments }) => segments.length > 0)
    layer.claim('vector-data', 'vectorPaths')
    draw(layer, networks.length > 0 ? mergeVectorNetworks(networks) : nothing())
  }
}

/** A list no script can change, nor the entries themselves. */
const frozen = <Item extends object>(items: Item[]): readonly Readonly<Item>[] =>
  Object.freeze(items.map((item) => Object.freeze(item)))

/** A network as Figma reads it: every part filled in, and each region with its own paints. */
function readNetwork(node: SceneNode): FigmaVectorNetwork {
  const network = node.vectorNetwork ?? nothing()
  const assumed = {
    ...pick(node, ['strokeCap', 'strokeJoin']),
    cornerRadius: 0,
    handleMirroring: 'NONE' as const
  }
  return Object.freeze({
    vertices: frozen(
      network.vertices.map((vertex) => ({ ...vertex, ...assumed, ...omitBy(vertex, isUndefined) }))
    ),
    segments: frozen(
      network.segments.map(({ tangentStart, tangentEnd, ...ends }) => ({
        ...ends,
        tangentStart: Object.freeze({ ...tangentStart }),
        tangentEnd: Object.freeze({ ...tangentEnd })
      }))
    ),
    regions: frozen(
      regionsOf(network).map(({ windingRule, loops }, at) => {
        const own = node.fillGeometry.at(at)
        return {
          windingRule,
          loops: frozen(loops.map((loop) => [...loop])),
          fillStyleId: own?.fillStyleId ?? '',
          fills: Object.freeze(copyFills(own?.fills ?? []))
        }
      })
    )
  })
}

const MIRRORINGS: readonly string[] = [
  'NONE',
  'ANGLE',
  'ANGLE_AND_LENGTH'
] satisfies HandleMirroring[]

const handleMirroring: Writable<HandleMirroring | typeof MIXED> = {
  get({ node }) {
    const used = uniq(
      node.vectorNetwork?.vertices.map((vertex) => vertex.handleMirroring ?? 'NONE') ?? []
    )
    return used.length > 1 ? MIXED : (used.at(0) ?? node.handleMirroring)
  },
  set(layer, mirroring) {
    if (typeof mirroring === 'symbol' || !MIRRORINGS.includes(mirroring)) {
      throw new TypeError(`Invalid handleMirroring: ${String(mirroring)}`)
    }
    const { vectorNetwork: network } = layer.node
    layer.claim('handle-mirroring', 'handleMirroring')
    const vertices = network?.vertices.map((vertex) => ({ ...vertex, handleMirroring: mirroring }))
    layer.change({
      handleMirroring: mirroring,
      vectorNetwork: network && vertices ? { ...network, vertices } : null
    })
  }
}

/** What only vectors have; a node gets these itself, so that scripts can test for them. */
export const vectorProperties = {
  vectorPaths,
  vectorNetwork: {
    get: ({ node }) => readNetwork(node),
    set: (layer, network: FigmaVectorNetwork) => drawNetwork(layer, network, 'vectorNetwork')
  },
  handleMirroring
} satisfies PropertyTable

export const vectorMethods = {
  setVectorNetworkAsync: async (layer, network: FigmaVectorNetwork): Promise<void> =>
    drawNetwork(layer, network, null)
} satisfies MethodTable
