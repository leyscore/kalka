import type { SceneGraph } from '@kalka/scene-graph'

/** A page, in the document that holds it. */
export interface PageRef {
  graph: SceneGraph
  pageId: string
}

/** A layer and what is inside it, in the document that holds them. */
export interface LayerRef {
  graph: SceneGraph
  id: string
}
