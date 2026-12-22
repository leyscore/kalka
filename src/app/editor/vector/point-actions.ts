import type { Editor } from '@kalka/core/editor'
import {
  breakAtVertex,
  deleteVertex,
  nearestPointOnNetwork,
  removeVertex,
  splitSegmentAt,
  vectorHandleParts
} from '@kalka/core/vector'
import type { VectorNetwork } from '@kalka/scene-graph'

import { createPathStep, rememberShape } from './session'
import type { VectorEditState } from './types'

/** How near the path, in screen pixels, the Pen tool adds a point to it. */
const ADD_POINT_REACH = 8

type Alignment = 'min' | 'center' | 'max'

function alignTo(values: readonly number[], align: Alignment): number {
  const min = values.reduce((least, value) => Math.min(least, value))
  const max = values.reduce((most, value) => Math.max(most, value))
  if (align === 'center') return (min + max) / 2
  return align === 'min' ? min : max
}

/** The network with point `gone` merged into point `kept`, and where that one is now. */
function mergePoints({ vertices, segments }: VectorNetwork, gone: number, kept: number) {
  const renumbered = (index: number) => (index > gone ? index - 1 : index)
  const target = renumbered(kept)
  const moved = (index: number) => (index === gone ? target : renumbered(index))
  const network: VectorNetwork = {
    vertices: vertices.toSpliced(gone, 1),
    segments: segments
      .map((segment) => ({ ...segment, start: moved(segment.start), end: moved(segment.end) }))
      .filter(({ start, end }) => start !== end),
    regions: []
  }
  return { network, selected: [target] }
}

/** Selecting, adding, joining, aligning and deleting the points of the open path. */
export function createVectorEditPointActions(editor: Editor, state: VectorEditState) {
  const step = createPathStep(editor, state)

  return {
    nodeEditSelectVertex(vertexIndex: number, addToSelection: boolean) {
      const session = state.nodeEditState
      if (!session) return
      const points = new Set(addToSelection ? session.selectedVertexIndices : [])
      // Adding a point that is selected takes it out.
      if (!points.delete(vertexIndex)) points.add(vertexIndex)
      session.selectedVertexIndices = points
      editor.requestRepaint()
    },

    nodeEditAlignVertices(axis: 'horizontal' | 'vertical', align: Alignment) {
      const session = state.nodeEditState
      if (!session || session.selectedVertexIndices.size < 2) return
      rememberShape(session)
      const { vertices } = session
      const along = axis === 'horizontal' ? 'x' : 'y'
      const points = [...session.selectedVertexIndices]
      const target = alignTo(
        points.map((index) => vertices[index][along]),
        align
      )
      for (const index of points) vertices[index] = { ...vertices[index], [along]: target }
      editor.requestRepaint()
    },

    /** Joins two ends of the path into one point, where the second is. */
    nodeEditConnectEndpoints(from: number, to: number) {
      step((shape) => {
        const exists = (index: number) => index >= 0 && index < shape.vertices.length
        return from !== to && exists(from) && exists(to) ? mergePoints(shape, from, to) : null
      })
    },

    nodeEditAddVertex(cx: number, cy: number) {
      step((shape) => {
        const nearest = nearestPointOnNetwork(cx, cy, shape, ADD_POINT_REACH / state.zoom)
        if (!nearest) return null
        const split = splitSegmentAt(shape, nearest.segmentIndex, nearest.t)
        return { network: split.network, selected: [split.newVertexIndex] }
      })
    },

    nodeEditRemoveVertex(vertexIndex: number) {
      step((shape) => {
        const network = removeVertex(shape, vertexIndex)
        return network && { network }
      })
    },

    /** Straightens the selected handles and takes the selected points out with their segments. */
    nodeEditDeleteSelected() {
      step((shape, { selectedHandles, selectedVertexIndices }) => {
        if (selectedHandles.size + selectedVertexIndices.size === 0) return null
        for (const id of selectedHandles) {
          const handle = vectorHandleParts(id)
          const segment = handle && shape.segments.at(handle.segmentIndex)
          if (segment) segment[handle.tangentField] = { x: 0, y: 0 }
        }
        let network = shape
        // From the last point back, so that the indices still to come stay right.
        for (const index of [...selectedVertexIndices].sort((a, b) => b - a)) {
          const next = deleteVertex(network, index)
          if (!next) break
          network = next
        }
        return { network }
      })
    },

    /** Opens the path at the first selected point. */
    nodeEditBreakAtVertex() {
      step((shape, { selectedVertexIndices }) => {
        const [point] = selectedVertexIndices
        if (selectedVertexIndices.size === 0) return null
        return { network: breakAtVertex(shape, point), selected: [point] }
      })
    }
  }
}
