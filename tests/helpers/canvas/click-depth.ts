import type { SceneGraph, SceneNode } from '@kalka/scene-graph'

/** Layers inside layers, to see which one a click picks. These run in the browser. */

/** A box with a color of its own: where it is in its parent, and how large. */
const boxed = (
  name: string,
  [x, y, width, height]: [number, number, number, number],
  [r, g, b]: [number, number, number]
): Partial<SceneNode> => ({
  name,
  x,
  y,
  width,
  height,
  fills: [{ type: 'SOLID', color: { r, g, b, a: 1 }, opacity: 1, visible: true }]
})

/** Two cards with a title over a button: one that lays them out itself and one that does not. */
export function createClickDepthCards(graph: SceneGraph, pageId: string) {
  const padding = { paddingTop: 24, paddingRight: 24, paddingBottom: 24, paddingLeft: 24 }
  const card = (kind: string, x: number, layoutMode: SceneNode['layoutMode']) => {
    const { id } = graph.createNode('FRAME', pageId, {
      ...boxed(`${kind} card`, [x, 100, 200, 240], [1, 1, 1]),
      ...padding,
      layoutMode,
      itemSpacing: 24
    })
    const title = boxed(`${kind} card title`, [24, 24, 152, 40], [0.85, 0.85, 0.9])
    const button = boxed(`${kind} card button`, [24, 88, 152, 40], [0.2, 0.4, 1])
    for (const part of [title, button]) graph.createNode('RECTANGLE', id, part)
    return id
  }
  return { auto: card('Auto', 100, 'VERTICAL'), plain: card('Plain', 400, 'NONE') }
}

/** A label in a cell in a grid in a board on the page. */
export function createNestedBoard(graph: SceneGraph, pageId: string) {
  const within = (parentId: string, props: Partial<SceneNode>) =>
    graph.createNode('FRAME', parentId, props).id
  const board = within(pageId, boxed('Board', [100, 100, 300, 300], [1, 1, 1]))
  const grid = within(board, boxed('Grid', [20, 20, 260, 260], [0.95, 0.95, 0.95]))
  const cell = within(grid, boxed('Cell', [40, 40, 80, 80], [0.1, 0.1, 0.1]))
  const label = graph.createNode('RECTANGLE', cell, boxed('Label', [20, 20, 40, 40], [1, 1, 1]))
  return { grid, cell, label: label.id }
}
