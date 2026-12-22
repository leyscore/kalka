import { SceneGraph, type SceneNode } from '@kalka/core'

export const firstPageId = (graph: SceneGraph) => graph.getPages()[0].id

/** A document with a second page, called `pageName`. */
export function makeSceneGraph(pageName = 'Test'): SceneGraph {
  const graph = new SceneGraph()
  graph.addPage(pageName)
  return graph
}

type Box = Pick<SceneNode, 'name' | 'x' | 'y' | 'width' | 'height'>

export const createRect = (graph: SceneGraph, parentId: string, box: Partial<Box> = {}) =>
  graph.createNode('RECTANGLE', parentId, { name: 'Rect', width: 50, height: 50, ...box })
