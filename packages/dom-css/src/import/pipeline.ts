/**
 * The steps every import shares. Whatever a design is written in, it becomes a design document
 * first; a stylesheet may be compiled for its Tailwind classes; the document becomes layers.
 */
import type { SceneGraph } from '@kalka/scene-graph'

import type { CSSComputeOptions, CSSRuntime, DesignDocument } from '../types'
import { mergeCSSText } from './css-text'
import { designDocumentToSceneGraph, type ToSceneGraphOptions } from './scene-graph'
import type { CompileTailwindCSSOptions } from './tailwind'

/** Utility classes to compile, and what Tailwind compiles them with. */
export interface TailwindClasses extends CompileTailwindCSSOptions {
  /** The classes, one by one or as they stand in markup. */
  classes: Iterable<string>
}

/** The CSS a source is drawn with, besides the stylesheets it brings itself. */
export interface ImportStyles {
  /** Comes after the source's own stylesheets. */
  cssText?: string
  /** Comes before `cssText`. */
  tailwind?: TailwindClasses
  compute?: CSSComputeOptions
}

/** How a source is styled on its way to a design document. */
export interface StylingOptions extends ImportStyles {
  /** What computes the styles, when not the runtime for where this runs. */
  runtime?: CSSRuntime
}

/** The stylesheet an import adds. Tailwind's compiler is large, so only its users load it. */
export async function addedCSS({ cssText, tailwind }: ImportStyles): Promise<string | undefined> {
  if (!tailwind) return cssText
  const { compileTailwindCSS } = await import('./tailwind')
  return mergeCSSText(await compileTailwindCSS(tailwind.classes, tailwind), cssText)
}

/** Builds the layers of a document once it is read, unless `signal` calls the import off. */
export function layersOf(
  reading: Promise<DesignDocument>,
  { signal, ...options }: ToSceneGraphOptions & { signal?: AbortSignal }
): Promise<SceneGraph> {
  return reading.then((design) => {
    signal?.throwIfAborted()
    const layers = designDocumentToSceneGraph(design, options)
    signal?.throwIfAborted()
    return layers
  })
}
