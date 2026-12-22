import type { SceneGraph } from '@kalka/scene-graph'

/** Puts a blue rectangle in the corner of the page. It runs in the browser, on its document. */
export function createPixelGridScene(graph: SceneGraph, pageId: string): void {
  const blue = { r: 0.3, g: 0.5, b: 1, a: 1 }
  graph.createNode('RECTANGLE', pageId, {
    name: 'Probe',
    width: 40,
    height: 30,
    fills: [{ type: 'SOLID', color: blue, opacity: 1, visible: true }]
  })
}
