import type { SceneGraph } from './index'
import type { Rect, Size, Vector } from './primitives'
import type { Fill, SceneNode } from './types'

/**
 * The tile that covers a layer painted with a pattern, repeated from the layer's corner. It holds
 * the source layer, drawn at `scale`, at each of `positions`.
 */
export interface PatternTileLayout {
  rect: Rect
  scale: number
  positions: Vector[]
}

function drawnSize(source: Size, scale: number): Size {
  return { width: source.width * scale, height: source.height * scale }
}

/** A second copy sits half a tile away in a honeycomb, lower for its rows and higher for columns. */
const SECOND_ROW: Partial<Record<NonNullable<Fill['patternTileType']>, 1 | -1>> = {
  HORIZONTAL_HEXAGONAL: 1,
  VERTICAL_HEXAGONAL: -1
}

/** The tile of a pattern fill, whose spacing is a share of the size the source is drawn at. */
export function patternTileLayout(source: Size, fill: Fill): PatternTileLayout {
  const scale = fill.scale && fill.scale > 0 ? fill.scale : 1
  const drawn = drawnSize(source, scale)
  const { x: spaceX, y: spaceY } = fill.patternSpacing ?? { x: 0, y: 0 }
  const gap = { x: drawn.width * spaceX, y: drawn.height * spaceY }
  const rect = { x: 0, y: 0, width: drawn.width + gap.x, height: drawn.height + gap.y }

  const first: Vector = { x: 0, y: 0 }
  if (fill.horizontalAlignment === 'END') first.x = -gap.x
  if (fill.verticalAlignment === 'END') first.y = -gap.y
  // Figma centers the gap across but the source itself down.
  if (fill.horizontalAlignment === 'CENTER') first.x = -gap.x / 2
  if (fill.verticalAlignment === 'CENTER') first.y = -drawn.height / 2

  const side = fill.patternTileType && SECOND_ROW[fill.patternTileType]
  if (!side) return { rect, scale, positions: [first] }
  const second = { x: first.x + rect.width / 2, y: first.y + (side * rect.height) / 2 }
  return { rect, scale, positions: [first, second] }
}

/**
 * Where to draw the source for one tile to look whole. A copy that crosses an edge is drawn again
 * a tile further, so that the part cut off on one side comes in on the other.
 */
export function patternTileCopies(source: Size, layout: PatternTileLayout): Vector[] {
  const { rect: tile, scale, positions } = layout
  const drawn = drawnSize(source, scale)
  const steps = [-1, 0, 1]
  const shifts = steps.flatMap((down) =>
    steps.map((across) => ({ x: across * tile.width, y: down * tile.height }))
  )
  return positions
    .flatMap(({ x, y }) => shifts.map((shift) => ({ x: x + shift.x, y: y + shift.y })))
    .filter(
      ({ x, y }) => x < tile.width && y < tile.height && x + drawn.width > 0 && y + drawn.height > 0
    )
}

/**
 * The layer that a pattern fill draws. A fill read from a file can name it by the id it had there.
 * Null when it is gone or empty, or when a layer would draw itself.
 */
export function patternSource(graph: SceneGraph, node: SceneNode, fill: Fill): SceneNode | null {
  const id = fill.type === 'PATTERN' ? fill.sourceNodeId : undefined
  if (!id || id === node.id || id === node.source.id) return null
  const source =
    graph.getNode(id) ?? graph.nodesSetting('source').find((layer) => layer.source.id === id)
  return source && source.width > 0 && source.height > 0 ? source : null
}
