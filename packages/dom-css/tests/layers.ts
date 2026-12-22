import {
  designDocumentToSceneGraph,
  sceneGraphToDesignDocument,
  type DesignDocument,
  type DesignElement,
  type DesignNode,
  type DesignStyleDeclaration
} from '#dom-css/index'

import type { SceneGraph, SceneNode } from '@kalka/scene-graph'

/** An element as a browser hands it over, with the styles it computed. */
export function box(
  tagName: string,
  computedStyle: DesignStyleDeclaration,
  children: Array<DesignNode | string> = []
): DesignElement {
  return {
    type: 'element',
    tagName,
    attrs: {},
    computedStyle,
    children: children.map((child) =>
      typeof child === 'string' ? { type: 'text', text: child } : child
    )
  }
}

export function pageOf(...children: DesignNode[]): DesignDocument {
  return { type: 'document', children }
}

/** The element found by taking one child after another, spaces between tags aside. */
export function elementAt(document: DesignDocument, ...path: number[]): DesignElement {
  let nodes = document.children
  let found: DesignElement | undefined
  for (const index of path) {
    found = nodes.filter((node) => node.type === 'element')[index]
    if (!found) throw new Error(`No element at ${path.join('/')}`)
    nodes = found.children
  }
  if (!found) throw new Error('An element needs a path')
  return found
}

/** The layer found the same way, from the first page. */
export function layerAt(graph: SceneGraph, ...path: number[]): SceneNode {
  let layer = graph.getPages()[0]
  for (const index of path) layer = layer && graph.getChildren(layer.id)[index]
  if (!layer) throw new Error(`No layer at ${path.join('/')}`)
  return layer
}

/** Reads boxes into layers and writes the layers back, the page around them left out. */
export function thereAndBack(...boxes: DesignElement[]): {
  graph: SceneGraph
  written: DesignDocument
} {
  const graph = designDocumentToSceneGraph(pageOf(...boxes))
  return { graph, written: pageOf(...elementAt(sceneGraphToDesignDocument(graph), 0).children) }
}
