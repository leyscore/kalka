import type { Rect } from '../primitives'
import { Extent } from './extent'

/** Points each path command carries, by its code: close, move, line, quadratic, cubic. */
const POINTS_BY_COMMAND = [0, 1, 1, 2, 3] as const
const BYTES_PER_POINT = 8

/** Points that follow a path command's byte; null for an unknown code, where a reader must stop. */
export function geometryCommandCoordCount(command: number): number | null {
  return POINTS_BY_COMMAND.at(command) ?? null
}

/**
 * The box around every point of these paths, control points included, or null when they hold none.
 * A cut-off or unknown command ends its path: what follows it can't be told apart from coordinates.
 */
export function geometryBlobBounds(paths: Array<{ commandsBlob: Uint8Array }>): Rect | null {
  const extent = new Extent()
  for (const { commandsBlob: blob } of paths) {
    const view = new DataView(blob.buffer, blob.byteOffset, blob.byteLength)
    let at = 0
    while (at < blob.length) {
      const points = geometryCommandCoordCount(blob[at++])
      if (points === null) break
      const end = at + points * BYTES_PER_POINT
      for (; at < end && at + BYTES_PER_POINT <= blob.length; at += BYTES_PER_POINT) {
        extent.addPoint(view.getFloat32(at, true), view.getFloat32(at + 4, true))
      }
      if (at < end) break
    }
  }
  return extent.isEmpty ? null : extent.toRect()
}
