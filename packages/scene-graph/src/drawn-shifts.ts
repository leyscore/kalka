import type { LayerReader } from './coordinate'
import type { SceneGraph } from './index'
import type { Vector } from './primitives'

/**
 * How far a page draws its elements from where it lays them out, as `transform: translate(-50%,
 * -50%)` does. A layer's place is the one its page lays it out at, which is what an edit writes,
 * so what follows the pointer or shows on the canvas adds this. Only the canvas knows it, from
 * the page it draws: neither the document nor a file has it.
 */
type Shifts = ReadonlyMap<string, Vector>

const drawn = new WeakMap<object, Map<string, Shifts>>()

function shiftIn(artboards: Iterable<Shifts>, id: string): Vector | undefined {
  for (const shifts of artboards) {
    const shift = shifts.get(id)
    if (shift) return shift
  }
  return undefined
}

function isSame(a: Shifts, b: Shifts): boolean {
  if (a.size !== b.size) return false
  return [...a].every(([id, { x, y }]) => {
    const other = b.get(id)
    return other?.x === x && other.y === y
  })
}

/** Keeps the shifts of an artboard's layers as drawn now. Says whether any changed. */
export function setDrawnShifts(graph: SceneGraph, artboardId: string, shifts: Shifts): boolean {
  const artboards = drawn.get(graph) ?? new Map<string, Shifts>()
  const before = artboards.get(artboardId) ?? new Map<string, Vector>()
  if (isSame(before, shifts)) return false
  if (shifts.size > 0) drawn.set(graph, artboards.set(artboardId, shifts))
  else if (artboards.delete(artboardId) && artboards.size === 0) drawn.delete(graph)
  for (const id of new Set([...before.keys(), ...shifts.keys()])) graph.layerIndex.moved(id)
  return true
}

/** Reads layers where the canvas draws them, rather than where their page lays them out. */
export function drawnLayers(
  graph: Pick<SceneGraph, 'getNode' | 'rootId'>
): LayerReader & Pick<SceneGraph, 'rootId'> {
  const artboards = drawn.get(graph)
  if (!artboards) return graph
  return {
    rootId: graph.rootId,
    getNode: (id) => graph.getNode(id),
    shiftOf: (id) => shiftIn(artboards.values(), id)
  }
}
