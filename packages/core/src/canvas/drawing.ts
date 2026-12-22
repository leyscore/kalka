import type { Canvas } from 'canvaskit-wasm'

import type { SceneGraph } from '@kalka/scene-graph'

import type { SkiaRenderer } from './renderer'

/** What turns a document's layers into paths and paints. */
export interface Studio {
  r: SkiaRenderer
  /** Where the layers a layer refers to are: its children, a pattern's source, its variables. */
  graph: SceneGraph
}

/** A studio at work on a canvas. A picture recorded on the way is the same drawing elsewhere. */
export interface Drawing extends Studio {
  canvas: Canvas
}
