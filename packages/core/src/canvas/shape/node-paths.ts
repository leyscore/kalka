import type { CanvasKit, Path } from 'canvaskit-wasm'
import { mapValues } from 'es-toolkit'

import type { GeometryPath, SceneNode } from '@kalka/scene-graph'
import type { Vector } from '@kalka/scene-graph/primitives'

import { geometryBlobToPath, vectorNetworkToPath } from '#core/vector'
import { strokeParts, type FilledParts } from '#core/vector/closed-parts'

type PartPaths = Record<keyof FilledParts, Path[]>

interface LayerPaths {
  network?: Path[]
  segments?: Path[]
  fill?: Path[]
  stroke?: Path[]
  parts?: PartPaths
  /** Outlines of stroked segments, by the stroke's style. */
  outlines: Map<string, Path[]>
}

type VectorNetwork = NonNullable<SceneNode['vectorNetwork']>

const FLAT_TANGENT = 0.001

function isFlat({ x, y }: Vector): boolean {
  return Math.abs(x) < FLAT_TANGENT && Math.abs(y) < FLAT_TANGENT
}

/** One path per segment, so each is stroked with caps of its own. */
function segmentPaths(ck: CanvasKit, { segments, vertices }: VectorNetwork): Path[] {
  return segments.map(({ start, end, tangentStart, tangentEnd }) => {
    const [a, b] = [vertices[start], vertices[end]]
    const path = new ck.PathBuilder()
    path.moveTo(a.x, a.y)
    if (isFlat(tangentStart) && isFlat(tangentEnd)) path.lineTo(b.x, b.y)
    else {
      const [outX, outY] = [a.x + tangentStart.x, a.y + tangentStart.y]
      path.cubicTo(outX, outY, b.x + tangentEnd.x, b.y + tangentEnd.y, b.x, b.y)
    }
    return path.detachAndDelete()
  })
}

/** The native paths of each layer's vector data, kept until the layer's geometry changes. */
export class NodePaths {
  private readonly layers = new Map<string, LayerPaths>()

  constructor(private readonly ck: CanvasKit) {}

  /** A vector's network as closed and open paths, or null without one. */
  network(node: SceneNode): Path[] | null {
    const network = node.vectorNetwork
    if (!network) return null
    return (this.layer(node).network ??= vectorNetworkToPath(this.ck, network))
  }

  /** A vector's segments one by one, or null when it has none. */
  segments(node: SceneNode): Path[] | null {
    const network = node.vectorNetwork
    if (!network || network.segments.length === 0) return null
    return (this.layer(node).segments ??= segmentPaths(this.ck, network))
  }

  /** The filled outlines a file saved with the layer, or null when it saved none. */
  fillGeometry(node: SceneNode): Path[] | null {
    if (node.fillGeometry.length === 0) return null
    return (this.layer(node).fill ??= this.saved(node.fillGeometry))
  }

  /** The stroke outlines a file saved with the layer, or null when it saved none. */
  strokeGeometry(node: SceneNode): Path[] | null {
    if (node.strokeGeometry.length === 0) return null
    return (this.layer(node).stroke ??= this.saved(node.strokeGeometry))
  }

  /** A vector's closed and open parts, for a stroke that lies on one side of what is closed. */
  parts(node: SceneNode): PartPaths {
    return (this.layer(node).parts ??= mapValues(strokeParts(node), (part) => this.saved(part)))
  }

  /** Outlines `make` draws once for a stroke style. */
  outlines(node: SceneNode, style: string, make: () => Path[]): Path[] {
    const { outlines } = this.layer(node)
    const known = outlines.get(style) ?? make()
    outlines.set(style, known)
    return known
  }

  drop(nodeId: string): void {
    const layer = this.layers.get(nodeId)
    if (!layer) return
    this.layers.delete(nodeId)
    const { network = [], segments = [], fill = [], stroke = [], parts, outlines } = layer
    const strokes = [...outlines.values()].flat()
    const sides = parts ? Object.values(parts).flat() : []
    const all = [...network, ...segments, ...fill, ...stroke, ...sides, ...strokes]
    for (const path of all) path.delete()
  }

  clear(): void {
    for (const id of this.layers.keys()) this.drop(id)
  }

  private layer(node: SceneNode): LayerPaths {
    let layer = this.layers.get(node.id)
    if (!layer) this.layers.set(node.id, (layer = { outlines: new Map() }))
    return layer
  }

  private saved(geometry: readonly GeometryPath[]): Path[] {
    return geometry.map(({ commandsBlob, windingRule }) =>
      geometryBlobToPath(this.ck, commandsBlob, windingRule)
    )
  }
}
