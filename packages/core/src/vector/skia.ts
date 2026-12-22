import type { CanvasKit, Path } from 'canvaskit-wasm'

import type { VectorNetwork, WindingRule } from '@kalka/scene-graph'
import { geometryCommandCoordCount } from '@kalka/scene-graph/geometry'

import { drawLoop, drawOpenPaths } from './drawing'

const BYTES_PER_POINT = 8

function fillType(ck: CanvasKit, windingRule: WindingRule) {
  return windingRule === 'EVENODD' ? ck.FillType.EvenOdd : ck.FillType.Winding
}

/** A path as Skia paths: one closed path per filled region, then one for all other segments. */
export function vectorNetworkToPath(ck: CanvasKit, network: VectorNetwork): Path[] {
  const { vertices, segments, regions } = network
  const paths = regions.map((region) => {
    const builder = new ck.PathBuilder()
    for (const loop of region.loops) drawLoop(builder, network, loop)
    builder.setFillType(fillType(ck, region.windingRule))
    return builder.detachAndDelete()
  })
  const filled = new Set(regions.flatMap((region) => region.loops.flat()))
  const open = segments.filter((_, index) => !filled.has(index))
  if (open.length > 0 || regions.length === 0) {
    const builder = new ck.PathBuilder()
    drawOpenPaths(builder, { vertices, segments: open })
    paths.push(builder.detachAndDelete())
  }
  return paths
}

/** A stored outline as a Skia path. An unknown or cut-off command ends it with what came before. */
export function geometryBlobToPath(
  ck: CanvasKit,
  blob: Uint8Array,
  windingRule: WindingRule
): Path {
  const builder = new ck.PathBuilder()
  const view = new DataView(blob.buffer, blob.byteOffset, blob.byteLength)
  let at = 0
  while (at < blob.length) {
    const points = geometryCommandCoordCount(blob[at])
    const start = at + 1
    const end = start + (points ?? 0) * BYTES_PER_POINT
    if (points === null || end > blob.length) return builder.detachAndDelete()
    const coordinate = (index: number) => view.getFloat32(start + index * 4, true)
    switch (blob[at]) {
      case 0:
        builder.close()
        break
      case 1:
        builder.moveTo(coordinate(0), coordinate(1))
        break
      case 2:
        builder.lineTo(coordinate(0), coordinate(1))
        break
      case 3:
        builder.quadTo(coordinate(0), coordinate(1), coordinate(2), coordinate(3))
        break
      default:
        builder.cubicTo(
          coordinate(0),
          coordinate(1),
          coordinate(2),
          coordinate(3),
          coordinate(4),
          coordinate(5)
        )
    }
    at = end
  }
  builder.setFillType(fillType(ck, windingRule))
  return builder.detachAndDelete()
}
