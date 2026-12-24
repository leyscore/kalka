import { stacked } from '#core-tests/helpers/sketch'

import { SceneGraph, type SceneNode } from '@kalka/scene-graph'

import { computeLayout } from '#core/layout'

/** A layer as its width, its height and what else it sets. */
export type Box = [width: number, height: number, set?: Partial<SceneNode>]

/** Where a layer is in its parent: x, y, width and height, to a hundredth of a pixel. */
export function placeOf({ x, y, width, height }: SceneNode): number[] {
  return [x, y, width, height].map((value) => Math.round(value * 100) / 100)
}

/** Lays boxes out in a frame. It is a row that keeps its size, unless `set` says otherwise. */
export function layOut([width, height, set]: Box, boxes: Box[]) {
  const graph = new SceneGraph()
  const frame = graph.createNode('FRAME', graph.getPages()[0].id, {
    ...stacked('HORIZONTAL', 'FIXED', 'FIXED'),
    width,
    height,
    ...set
  })
  for (const [boxWidth, boxHeight, own] of boxes)
    graph.createNode('RECTANGLE', frame.id, { width: boxWidth, height: boxHeight, ...own })
  computeLayout(graph, frame.id)
  return {
    size: [frame.width, frame.height],
    places: graph.getChildren(frame.id).map(placeOf)
  }
}
