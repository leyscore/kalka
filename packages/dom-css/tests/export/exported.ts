import { draw, type Sketch } from '#dom-css-tests/drawing'
import {
  sceneNodeToDesignDocument,
  type DesignElement,
  type DesignNode
} from '#dom-css/export/index'

import { SceneGraph, type SceneNode } from '@kalka/scene-graph'

type Options = Parameters<typeof sceneNodeToDesignDocument>[2]

/** A layer, and the elements that the export writes for it and those inside it. */
export interface Exported {
  graph: SceneGraph
  node: SceneNode
  element: DesignElement
  /** The element of the layer with this name. */
  at: (name: string) => DesignElement
}

function elementsIn(node: DesignNode): DesignElement[] {
  return node.type === 'element' ? [node, ...node.children.flatMap(elementsIn)] : []
}

export function exportNode(graph: SceneGraph, node: SceneNode, options?: Options): Exported {
  const [element] = sceneNodeToDesignDocument(graph, node.id, options).children
  if (element?.type !== 'element') throw new Error(`${node.name} is exported as nothing`)
  return {
    graph,
    node,
    element,
    at(name) {
      const found = elementsIn(element).find((each) => each.sourceSceneNode?.name === name)
      if (!found) throw new Error(`${name} is exported as nothing`)
      return found
    }
  }
}

/** Draws a layer on the first page, and exports it. */
export function exported(sketch: Sketch, options?: Options, graph = new SceneGraph()): Exported {
  return exportNode(graph, draw(graph, graph.getPages()[0].id, sketch), options)
}
