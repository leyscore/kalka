import type { Point, Stage } from '#vue-tests/shared/input/stage'

import type { GeometryPath } from '@kalka/scene-graph'
import type { Vector } from '@kalka/scene-graph/primitives'
import { collectResizeDescendants, createResizeSnapshot } from '@kalka/scene-graph/resize'

import { applyResize, commitResizePreview } from '#vue/shared/input/resize'
import type { DragResize, HandlePosition } from '#vue/shared/input/types'

/** A press on a handle of a layer of the page, as it is before the pointer moves. */
export function grab({ editor, layer }: Stage, name: string, handle: HandlePosition = 'se') {
  const node = layer(name)
  const before = createResizeSnapshot(node)
  const drag: DragResize = {
    type: 'resize',
    nodeId: node.id,
    handle,
    start: {
      x: before.x + (handle.includes('w') ? 0 : before.width),
      y: before.y + (handle.includes('n') ? 0 : before.height)
    },
    before,
    inside: collectResizeDescendants(editor.graph, node.id)
  }
  return drag
}

/** Moves a pressed handle, and lets it go there. */
export function release({ editor }: Stage, drag: DragResize, [dx, dy]: Point, free = false) {
  applyResize(drag, drag.start.x + dx, drag.start.y + dy, false, editor, free)
  commitResizePreview(drag, editor)
}

/** A closed outline through some points, as layers keep what they draw. */
export function outline(...points: Point[]): GeometryPath {
  const bytes = new DataView(new ArrayBuffer(points.length * 9 + 1))
  for (const [index, [x, y]] of points.entries()) {
    bytes.setUint8(index * 9, index === 0 ? 1 : 2)
    bytes.setFloat32(index * 9 + 1, x, true)
    bytes.setFloat32(index * 9 + 5, y, true)
  }
  return { windingRule: 'NONZERO', commandsBlob: new Uint8Array(bytes.buffer) }
}

export const square = (side: number) => outline([0, 0], [side, 0], [side, side], [0, side])

export const far = ({ x, y }: Vector, from: Vector) => Math.hypot(x - from.x, y - from.y)
