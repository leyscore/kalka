import type { Editor, EditorState, Tool } from '@kalka/core/editor'
import { transformVectorNetwork, type VectorNetwork, type VectorSegment } from '@kalka/scene-graph'
import { getWorldMatrix } from '@kalka/scene-graph/coordinate'

/** A segment followed from one of its ends to the other. */
interface Step {
  to: number
  leaving: VectorSegment['tangentStart']
  arriving: VectorSegment['tangentEnd']
}

function stepFrom(vertex: number, segment: VectorSegment): Step | null {
  const { start, end, tangentStart, tangentEnd } = segment
  if (start === vertex) return { to: end, leaving: tangentStart, arriving: tangentEnd }
  if (end === vertex) return { to: start, leaving: tangentEnd, arriving: tangentStart }
  return null
}

/** Follows a path from a point until it ends or comes back on itself. */
function follow(segments: readonly VectorSegment[], from: number): Step[] {
  const seen = new Set([from])
  const steps: Step[] = []
  for (let at = from; ;) {
    let next: Step | null = null
    for (const segment of segments) {
      const step = stepFrom(at, segment)
      if (!step || seen.has(step.to)) continue
      next = step
      break
    }
    if (!next) return steps
    seen.add(next.to)
    steps.push(next)
    at = next.to
  }
}

/** The path that ends at a point, in the order the pen would have drawn it. */
function drawnUpTo({ vertices, segments }: VectorNetwork, lastPoint: number) {
  const first = follow(segments, lastPoint).at(-1)?.to ?? lastPoint
  const steps = follow(segments, first)
  return {
    vertices: [vertices[first], ...steps.map(({ to }) => vertices[to])],
    segments: steps.map(({ leaving, arriving }, index) => ({
      start: index,
      end: index + 1,
      tangentStart: { ...leaving },
      tangentEnd: { ...arriving }
    }))
  }
}

/** What the app adds to the Pen: a path is kept when another tool takes over, and can go on. */
export function createPenActions(editor: Editor, state: EditorState) {
  return {
    /** Picks a tool. The path being drawn is finished first, except to pan the canvas. */
    setTool(tool: Tool): void {
      if (state.penState && tool !== 'PEN' && tool !== 'HAND') editor.penCommit(false)
      editor.setTool(tool)
    },

    /**
     * Goes on with a path from one of its ends. The Pen draws on the page, so the path leaves its
     * layer, wherever that is and however it is turned, until it is finished again.
     */
    penResumeFromEndpoint(nodeId: string, endpoint: number): void {
      const { graph } = editor
      const layer = graph.getNode(nodeId)
      if (layer?.type !== 'VECTOR' || !layer.vectorNetwork) return
      const onPage = transformVectorNetwork(getWorldMatrix(layer, graph), layer.vectorNetwork)
      state.penState = {
        ...drawnUpTo(onPage, endpoint),
        resumingNodeId: nodeId,
        resumedFills: [...layer.fills],
        resumedStrokes: [...layer.strokes],
        dragTangent: null,
        oppositeDragTangent: null,
        closingToFirst: false,
        pendingClose: false
      }
      graph.deleteNode(nodeId)
      editor.clearSelection()
      editor.setTool('PEN')
      editor.requestRender()
    }
  }
}
