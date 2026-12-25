import type { SceneNode } from '@kalka/scene-graph'

type Box = Pick<SceneNode, 'x' | 'y' | 'width' | 'height'>

/** How much two spans share; below zero, how far apart they are. */
const shared = (a: number, aLength: number, b: number, bLength: number) =>
  Math.min(a + aLength, b + bLength) - Math.max(a, b)

/**
 * Which of two boxes is read first: below zero for `a`, above for `b`, and zero when nothing says.
 * One is read before what is under it, and before what is beside it. Boxes that are neither, such
 * as the end of a column and the start of the next, can be read either way.
 */
function readFirst(a: Box, b: Box, isRightToLeft: boolean): number {
  const across = shared(a.x, a.width, b.x, b.width)
  const down = shared(a.y, a.height, b.y, b.height)
  if (across > 0 && down <= 0) return a.y - b.y
  // Beside each other, and not only by a corner.
  if (across <= 0 && down > Math.min(a.height, b.height) / 2)
    return isRightToLeft ? b.x - a.x : a.x - b.x
  return 0
}

const overlap = (a: Box, b: Box) =>
  shared(a.x, a.width, b.x, b.width) > 0 && shared(a.y, a.height, b.y, b.height) > 0

/**
 * Layers in the order they are read, moved as little as that takes; null when they already are, or
 * when no order suits them all. Layers over one another keep theirs, so all is drawn as it was.
 */
export function orderAsRead(
  layers: readonly SceneNode[],
  hasContent: (layer: SceneNode) => boolean,
  { isRightToLeft = false } = {}
): SceneNode[] | null {
  const read = new Set(layers.filter(hasContent))
  if (read.size < 2) return null
  /** How many layers have to come before each one. */
  const waits = new Map(layers.map((layer) => [layer, 0]))
  const frees = new Map(layers.map((layer): [SceneNode, SceneNode[]] => [layer, []]))
  let isInOrder = true
  for (const [index, layer] of layers.entries())
    for (const later of layers.slice(index + 1)) {
      const order = read.has(layer) && read.has(later) ? readFirst(layer, later, isRightToLeft) : 0
      if (order === 0 && !overlap(layer, later)) continue
      if (order > 0) isInOrder = false
      const [first, second] = order > 0 ? [later, layer] : [layer, later]
      frees.get(first)?.push(second)
      waits.set(second, (waits.get(second) ?? 0) + 1)
    }
  if (isInOrder) return null

  const ordered: SceneNode[] = []
  const left = new Set(layers)
  while (left.size > 0) {
    const next = [...left].find((layer) => waits.get(layer) === 0)
    if (!next) return null
    left.delete(next)
    ordered.push(next)
    for (const layer of frees.get(next) ?? []) waits.set(layer, (waits.get(layer) ?? 0) - 1)
  }
  return ordered
}
