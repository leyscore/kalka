import type { SceneGraph, SceneNode } from '@kalka/scene-graph'

import type { DesignTokens } from '../tokens/references'
import type { DesignDocument, DesignElement } from '../types'
import type { HairlineScale } from './hairlines'
import { LayerProjector } from './projector'

/**
 * Draws a layer as an `<svg>` of its size. The engine's SVG export does it, which this package
 * cannot depend on, so callers that have it pass it in.
 */
export type VectorElementRenderer = (graph: SceneGraph, node: SceneNode) => DesignElement | null

export interface SceneGraphToDesignOptions {
  /** Whose layers to project, by default the document's. */
  rootId?: string

  // What is projected

  /** Layers that show though they are hidden, as a component shows a tab's panel by itself. */
  shown?: ReadonlySet<string>
  /** Includes what only the document itself uses, such as the definitions of shared styles. */
  internal?: boolean
  /** Leaves out what is inside the root, to restyle its element alone. A text keeps its words. */
  shallow?: boolean
  /** Whether elements say which layer they are of. They do unless this is false. */
  includeSourceIds?: boolean

  // How it is written. The first three are on unless false: a format that saves the fields of a
  // layer can do without the CSS that is worked out from them.

  /**
   * Writes a field bound to a variable as `var(--name)` where that draws the same. Passing the
   * references themselves saves making new ones for each of many projections.
   */
  tokens?: boolean | DesignTokens
  /** Applies masks, with `mask-image` on the layers above them. */
  masks?: boolean
  /** Draws patterns, and images `object-fit` cannot place or that lie among other fills, as backgrounds. */
  tiles?: boolean
  /** Draws what no box can: vectors, icons, text on a path. Without it they are plain boxes. */
  vectorElement?: VectorElementRenderer

  // To draw as the canvas does

  /** Fixes frames that hug at the size their file has for them, as the author last saw them. */
  derivedSizes?: boolean
  /** Fonts for characters a text's own lacks, in the order the canvas tries them. */
  fontFallbacks?: readonly string[]
  /** Fades strokes thinner than a device pixel, given how many of those a CSS pixel has. */
  hairlineScale?: HairlineScale
}

function projectionOf(
  graph: SceneGraph,
  layers: readonly SceneNode[],
  options: SceneGraphToDesignOptions
): DesignDocument {
  const projector = new LayerProjector(graph, options)
  const children = layers.flatMap((layer) => projector.root(layer) ?? [])
  return { type: 'document', sourceGraph: graph, tokens: projector.tokens, children }
}

/** The layers in a root as elements side by side, without the root itself. */
export function sceneGraphToDesignDocument(
  graph: SceneGraph,
  options: SceneGraphToDesignOptions = {}
): DesignDocument {
  return projectionOf(graph, graph.getChildren(options.rootId ?? graph.rootId), options)
}

/** A layer and all in it as one element. The document is empty when there is no such layer. */
export function sceneNodeToDesignDocument(
  graph: SceneGraph,
  nodeId: string,
  options: Omit<SceneGraphToDesignOptions, 'rootId'> = {}
): DesignDocument {
  return layerProjection(graph, options)(nodeId)
}

/**
 * `sceneNodeToDesignDocument` for many layers of a graph that does not change meanwhile. What is
 * found out about a parent serves all of its layers, where asking layer by layer reads them all
 * again each time.
 */
export function layerProjection(
  graph: SceneGraph,
  options: Omit<SceneGraphToDesignOptions, 'rootId'> = {}
): (nodeId: string) => DesignDocument {
  const projector = new LayerProjector(graph, options)
  return (nodeId) => {
    const layer = graph.getNode(nodeId)
    const root = layer && projector.root(layer)
    return {
      type: 'document',
      sourceGraph: graph,
      tokens: projector.tokens,
      children: root ? [root] : []
    }
  }
}

export type { SceneGraphToDesignOptions as ToDesignDocumentOptions }
