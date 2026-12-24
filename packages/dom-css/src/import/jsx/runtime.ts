import type { DesignDocument } from '#dom-css/types'

import { addedCSS, layersOf, type StylingOptions } from '../pipeline'
import type { ToSceneGraphOptions } from '../scene-graph'
import { jsxDocument, type JSXChild } from './core'

export { Fragment, jsx, jsxs } from './core'
export type {
  JSX,
  JSXChild,
  JSXElementProps,
  JSXStyleInput,
  JSXStyleObject,
  JSXStyleValue,
  JSXTag
} from './core'

/** JSX as a design document, with computed styles if any option has to do with them. */
export async function jsxToDesignDocument(
  input: JSXChild,
  { runtime, ...styles }: StylingOptions = {}
): Promise<DesignDocument> {
  const written = jsxDocument(input)
  const css = await addedCSS(styles)
  if (!css && !runtime && !styles.compute) return written
  // Compiled JSX imports this file, and mostly has no use for a runtime.
  const styler = runtime ?? (await import('#dom-css/runtime')).createCSSRuntime()
  return styler.computeStyles(written, css, styles.compute)
}

export const jsxToSceneGraph = (
  input: JSXChild,
  options: StylingOptions & ToSceneGraphOptions = {}
) => layersOf(jsxToDesignDocument(input, options), options)
