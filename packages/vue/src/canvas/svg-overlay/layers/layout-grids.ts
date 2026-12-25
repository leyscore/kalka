import { hasLayoutGrids, layoutGridPaints, PageIndex } from '@kalka/core/canvas'
import { createSceneGeometry } from '@kalka/core/geometry'
import type { SceneGraph, SceneNode } from '@kalka/scene-graph'

import { viewOf } from '#vue/canvas/svg-overlay/draw'
import type { OverlayContext } from '#vue/canvas/svg-overlay/layers/selection'
import { css, type OverlayShape } from '#vue/canvas/svg-overlay/shapes'

/** Fields that show or hide a layer and the frames in it. */
const SHOWN_FIELDS = new Set<string>(['visible', 'internalOnly', 'type'])
/** Fields a frame's grids are read from. */
const GRID_FIELDS = new Set<string>(['layoutGrids', 'source'])

/** Whether a layer shows on the page: it and all that is around it, up to the page, do. */
function showsOnPage(graph: SceneGraph, layer: Readonly<SceneNode>, pageId: string): boolean {
  let at: Readonly<SceneNode> | undefined = layer
  // No longer a climb than there are layers, so parents in a loop in bad data cannot hang it.
  for (let stepsLeft = graph.nodeCount; at && stepsLeft > 0; stepsLeft--) {
    if (!at.visible || at.internalOnly) return false
    if (at.id === pageId) return true
    at = at.parentId ? graph.getNode(at.parentId) : undefined
  }
  return false
}

/** Starts from the few layers that have grids rather than from the page and all its layers. */
function findGridFrames(graph: SceneGraph, pageId: string): Set<string> {
  const frames = graph
    .nodesSetting('layoutGrids')
    .filter(
      (layer) =>
        layer.type !== 'CANVAS' && hasLayoutGrids(layer) && showsOnPage(graph, layer, pageId)
    )
  return new Set(frames.map((frame) => frame.id))
}

/**
 * The page's frames with layout grids, found once and again only after an
 * edit that removes, hides or moves a layer, adds one with grids, or gives a layer grids or takes
 * them away.
 */
export function createGridFrames(): PageIndex<Set<string>> {
  return new PageIndex({
    build: findGridFrames,
    affects: (change, ids, graph) => {
      // A layer is added without children, so it changes the frames found only by its own grids.
      if (change.kind === 'structure') return !change.created || hasLayoutGrids(change.created)
      const keys = Object.keys(change.changes)
      if (keys.some((key) => SHOWN_FIELDS.has(key))) return true
      if (!keys.some((key) => GRID_FIELDS.has(key))) return false
      const node = graph.getNode(change.id)
      return !!node && hasLayoutGrids(node) !== ids.has(change.id)
    }
  })
}

/** Frames' layout grids, column, row, and square, over their content as Figma shows them. */
export function layoutGridsLayer(
  context: OverlayContext,
  pageId: string,
  gridFrames: PageIndex<Set<string>>
): OverlayShape[] {
  const ids = gridFrames.get(context.graph, pageId)
  if (ids.size === 0) return []
  const frames = [...ids]
    .map((id) => context.graph.getNode(id))
    .filter((node): node is SceneNode => node !== undefined)
  const geometry = createSceneGeometry(context.graph, context.overlays.rotationPreview)
  return frames.map((node) => ({
    type: 'group',
    matrix: geometry.screenMatrix(node, viewOf(context, node)),
    children: layoutGridPaints(node).flatMap(({ color, rects }) =>
      rects.map(([x, y, width, height]) => ({
        type: 'rect',
        x,
        y,
        width,
        height,
        fill: css(color)
      }))
    )
  }))
}
