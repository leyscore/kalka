import { parse, type DefaultTreeAdapterTypes } from 'parse5'

import { createCSSRuntime } from '../runtime'
import type { DesignDocument } from '../types'
import { mergeCSSText } from './css-text'
import { layersOf, tailwindCSSText, type StylingOptions, type WithTailwind } from './pipeline'
import type { ToSceneGraphOptions } from './scene-graph'

export type HTMLToDesignDocumentOptions = StylingOptions
export type HTMLToSceneGraphOptions = HTMLToDesignDocumentOptions & ToSceneGraphOptions
export type TailwindHTMLToDesignDocumentOptions = WithTailwind<HTMLToDesignDocumentOptions>
export type TailwindHTMLToSceneGraphOptions = WithTailwind<HTMLToSceneGraphOptions>

/** The text of the `<style>` elements at and below a node, in document order. */
function* styleSheets(node: DefaultTreeAdapterTypes.Node): Generator<string> {
  if (!('childNodes' in node)) return
  if (node.nodeName === 'style')
    yield node.childNodes.map((child) => ('value' in child ? child.value : '')).join('')
  else for (const child of node.childNodes) yield* styleSheets(child)
}

export async function htmlToDesignDocument(
  html: string,
  { cssText, runtime = createCSSRuntime(), compute }: HTMLToDesignDocumentOptions = {}
): Promise<DesignDocument> {
  const styles = mergeCSSText(...styleSheets(parse(html)), cssText)
  return runtime.computeStyles(runtime.parseHTML(html), styles, compute)
}

export async function tailwindHTMLToDesignDocument(
  html: string,
  candidates: string | Iterable<string>,
  options: TailwindHTMLToDesignDocumentOptions = {}
): Promise<DesignDocument> {
  const cssText = await tailwindCSSText(candidates, options)
  return htmlToDesignDocument(html, { ...options, cssText })
}

export const htmlToSceneGraph = (html: string, options: HTMLToSceneGraphOptions = {}) =>
  layersOf(htmlToDesignDocument(html, options), options)

export const tailwindHTMLToSceneGraph = (
  html: string,
  candidates: string | Iterable<string>,
  options: TailwindHTMLToSceneGraphOptions = {}
) => layersOf(tailwindHTMLToDesignDocument(html, candidates, options), options)
