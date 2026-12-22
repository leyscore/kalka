import type { DesignDocument } from '#dom-css/types'

import { layersOf, tailwindCSSText, type StylingOptions, type WithTailwind } from '../pipeline'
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

export type JSXToDesignDocumentOptions = StylingOptions
export type JSXToSceneGraphOptions = JSXToDesignDocumentOptions & ToSceneGraphOptions
export type TailwindJSXToDesignDocumentOptions = WithTailwind<JSXToDesignDocumentOptions>
export type TailwindJSXToSceneGraphOptions = WithTailwind<JSXToSceneGraphOptions>

/** JSX as a design document, with computed styles if any option has to do with them. */
export async function jsxToDesignDocument(
  input: JSXChild,
  { cssText, runtime, compute }: JSXToDesignDocumentOptions = {}
): Promise<DesignDocument> {
  const document = jsxDocument(input)
  if (!cssText && !runtime && !compute) return document
  // Compiled JSX imports this file, and mostly has no use for a runtime.
  const styler = runtime ?? (await import('#dom-css/runtime')).createCSSRuntime()
  return styler.computeStyles(document, cssText, compute)
}

export async function tailwindJSXToDesignDocument(
  input: JSXChild,
  candidates: string | Iterable<string>,
  options: TailwindJSXToDesignDocumentOptions = {}
): Promise<DesignDocument> {
  const cssText = await tailwindCSSText(candidates, options)
  return jsxToDesignDocument(input, { ...options, cssText })
}

export const jsxToSceneGraph = (input: JSXChild, options: JSXToSceneGraphOptions = {}) =>
  layersOf(jsxToDesignDocument(input, options), options)

export const tailwindJSXToSceneGraph = (
  input: JSXChild,
  candidates: string | Iterable<string>,
  options: TailwindJSXToSceneGraphOptions = {}
) => layersOf(tailwindJSXToDesignDocument(input, candidates, options), options)
