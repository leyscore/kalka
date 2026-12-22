import type { SceneNode } from '@kalka/scene-graph'

type Look = Partial<SceneNode>

const painted = (r: number, g: number, b: number): Look => ({
  fills: [{ type: 'SOLID', color: { r, g, b, a: 1 }, opacity: 1, visible: true }]
})

const sized = (width: number, height: number): Look => ({ width, height })

const padded = (padding: number): Look => ({
  paddingTop: padding,
  paddingRight: padding,
  paddingBottom: padding,
  paddingLeft: padding
})

/**
 * A board with a row of two shapes, and a shape that lies over the board. The board and the row
 * can take the size of what they hold; the board can be turned and clip. This runs in the browser.
 */
export function createPlacementBoard({ hugs = false, isTurned = false }) {
  const store = window.kalka?.getStore?.()
  if (!store) throw new Error('No open document')
  const { graph, state } = store
  const sizing = hugs ? 'HUG' : 'FIXED'
  const laidOut: Look = { primaryAxisSizing: sizing, counterAxisSizing: sizing }

  const board = graph.createNode('FRAME', state.currentPageId, {
    ...sized(420, 260),
    ...padded(20),
    ...painted(0.12, 0.14, 0.2),
    ...laidOut,
    name: 'Board',
    x: 60,
    y: 70,
    layoutMode: 'VERTICAL',
    cornerRadius: 16,
    ...(isTurned && { rotation: 12, clipsContent: true })
  })
  const row = graph.createNode('FRAME', board.id, {
    ...sized(380, 160),
    ...padded(12),
    ...painted(0.85, 0.87, 0.92),
    ...laidOut,
    name: 'Row',
    layoutMode: 'HORIZONTAL',
    itemSpacing: 12,
    layoutAlignSelf: hugs ? 'AUTO' : 'STRETCH'
  })
  const shape = (name: string, parentId: string, ...looks: Look[]) =>
    graph.createNode('RECTANGLE', parentId, Object.assign({ name }, ...looks))
  const left = shape('Left', row.id, sized(44, 56), painted(0.93, 0.3, 0.3))
  shape('Right', row.id, sized(66, 84), painted(0.2, 0.45, 0.94))
  const over = { x: 230, y: 150, cornerRadius: 10 }
  shape('Over', state.currentPageId, sized(100, 110), painted(0.1, 0.75, 0.6), over)

  store.runLayoutForNode(board.id)
  store.requestRender()
  return { board: board.id, row: row.id, left: left.id }
}
