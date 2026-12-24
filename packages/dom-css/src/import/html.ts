import { parse, type DefaultTreeAdapterTypes } from 'parse5'

import { createCSSRuntime } from '../runtime'
import type { DesignDocument } from '../types'
import { mergeCSSText } from './css-text'
import { addedCSS, layersOf, type StylingOptions } from './pipeline'
import type { ToSceneGraphOptions } from './scene-graph'

/** The text of the `<style>` elements at and below a node, in document order. */
function* styleSheets(node: DefaultTreeAdapterTypes.Node): Generator<string> {
  if (!('childNodes' in node)) return
  if (node.nodeName === 'style')
    yield node.childNodes.map((child) => ('value' in child ? child.value : '')).join('')
  else for (const child of node.childNodes) yield* styleSheets(child)
}

export async function htmlToDesignDocument(
  html: string,
  { runtime = createCSSRuntime(), ...styles }: StylingOptions = {}
): Promise<DesignDocument> {
  const css = mergeCSSText(...styleSheets(parse(html)), await addedCSS(styles))
  return runtime.computeStyles(runtime.parseHTML(html), css, styles.compute)
}

export const htmlToSceneGraph = (
  html: string,
  options: StylingOptions & ToSceneGraphOptions = {}
) =>
  layersOf(htmlToDesignDocument(html, options), {
    windowWidth: options.compute?.windowWidth,
    ...options
  })
