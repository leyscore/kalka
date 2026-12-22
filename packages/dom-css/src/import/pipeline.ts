/**
 * The steps every import shares. Whatever a design is written in, it becomes a design document
 * first; a stylesheet may be compiled for its Tailwind classes; the document becomes layers.
 */
import type { SceneGraph } from '@kalka/scene-graph'

import type { CSSComputeOptions, CSSRuntime, DesignDocument } from '../types'
import { designDocumentToSceneGraph, type ToSceneGraphOptions } from './scene-graph'
import type { CompileTailwindCSSOptions } from './tailwind'

/** How a source is styled on its way to a design document. */
export interface StylingOptions {
  /** A stylesheet for the source, coming after any it brings. */
  cssText?: string
  /** What computes the styles, when not the runtime for where this runs. */
  runtime?: CSSRuntime
  compute?: CSSComputeOptions
}

/** The same with the stylesheet compiled from Tailwind classes. */
export type WithTailwind<Options> = Omit<Options, 'cssText'> & CompileTailwindCSSOptions

/** Compiles Tailwind classes. The compiler is large, so it only loads for those who use it. */
export async function tailwindCSSText(
  candidates: string | Iterable<string>,
  options: CompileTailwindCSSOptions
): Promise<string> {
  const { compileTailwindCSS } = await import('./tailwind')
  return compileTailwindCSS(candidates, options)
}

/** Waits for a document and builds its layers, unless the import is called off in between. */
export async function layersOf(
  reading: Promise<DesignDocument>,
  options: ToSceneGraphOptions & { signal?: AbortSignal }
): Promise<SceneGraph> {
  const document = await reading
  options.signal?.throwIfAborted()
  const graph = designDocumentToSceneGraph(document, options)
  options.signal?.throwIfAborted()
  return graph
}
