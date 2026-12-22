/** Imports for pages: the browser itself parses, styles and lays out what comes in. */
import { mergeCSSText } from './import/css-text'
import { jsxDocument, type JSXChild } from './import/jsx/core'
import { layersOf, tailwindCSSText, type WithTailwind } from './import/pipeline'
import type { ToSceneGraphOptions } from './import/scene-graph'
import {
  createBrowserCSSRuntime,
  parseInert,
  requirePage,
  type BrowserCSSRuntimeOptions
} from './runtime/browser'
import type { CSSComputeOptions, DesignDocument } from './types'

export { Fragment, jsx, jsxs } from './import/jsx/core'
export type { JSXChild, JSXElementProps, JSXStyleInput, JSXTag } from './import/jsx/core'

export interface BrowserToDesignDocumentOptions extends BrowserCSSRuntimeOptions {
  /** A stylesheet for the source, coming after any it brings. */
  cssText?: string
  compute?: CSSComputeOptions
  /** Calls the import off, which then throws the signal's reason. */
  signal?: AbortSignal
}

export type BrowserToSceneGraphOptions = BrowserToDesignDocumentOptions & ToSceneGraphOptions
export type BrowserTailwindToDesignDocumentOptions = WithTailwind<BrowserToDesignDocumentOptions>
export type BrowserTailwindToSceneGraphOptions = WithTailwind<BrowserToSceneGraphOptions>

export type BrowserHTMLToDesignDocumentOptions = BrowserToDesignDocumentOptions
export type BrowserHTMLToSceneGraphOptions = BrowserToSceneGraphOptions
export type BrowserTailwindHTMLToDesignDocumentOptions = BrowserTailwindToDesignDocumentOptions
export type BrowserTailwindHTMLToSceneGraphOptions = BrowserTailwindToSceneGraphOptions

const HELPERS = 'Browser DOM/CSS helpers require'

/** An import gets a frame to itself unless asked otherwise, so the app's styles stay out of it. */
const isolated = ({ sandbox = 'iframe', document }: BrowserCSSRuntimeOptions) =>
  createBrowserCSSRuntime({ sandbox, document })

export async function browserHTMLToDesignDocument(
  html: string,
  options: BrowserHTMLToDesignDocumentOptions = {}
): Promise<DesignDocument> {
  options.signal?.throwIfAborted()
  const page = requirePage(options.document, HELPERS)
  const styles = parseInert(page, html, HELPERS).querySelectorAll('style')
  const embedded = Array.from(styles, (style) => style.textContent)
  const runtime = isolated({ ...options, document: page })
  const cssText = mergeCSSText(...embedded, options.cssText)
  return runtime.computeStyles(runtime.parseHTML(html), cssText, options.compute)
}

export async function browserJSXToDesignDocument(
  input: JSXChild,
  options: BrowserToDesignDocumentOptions = {}
): Promise<DesignDocument> {
  return isolated(options).computeStyles(jsxDocument(input), options.cssText, options.compute)
}

export async function browserTailwindHTMLToDesignDocument(
  html: string,
  candidates: string | Iterable<string>,
  options: BrowserTailwindHTMLToDesignDocumentOptions = {}
): Promise<DesignDocument> {
  const cssText = await tailwindCSSText(candidates, options)
  return browserHTMLToDesignDocument(html, { ...options, cssText })
}

export async function browserTailwindJSXToDesignDocument(
  input: JSXChild,
  candidates: string | Iterable<string>,
  options: BrowserTailwindToDesignDocumentOptions = {}
): Promise<DesignDocument> {
  const cssText = await tailwindCSSText(candidates, options)
  return browserJSXToDesignDocument(input, { ...options, cssText })
}

export const browserHTMLToSceneGraph = (
  html: string,
  options: BrowserHTMLToSceneGraphOptions = {}
) => layersOf(browserHTMLToDesignDocument(html, options), options)

export const browserJSXToSceneGraph = (input: JSXChild, options: BrowserToSceneGraphOptions = {}) =>
  layersOf(browserJSXToDesignDocument(input, options), options)

export const browserTailwindHTMLToSceneGraph = (
  html: string,
  candidates: string | Iterable<string>,
  options: BrowserTailwindHTMLToSceneGraphOptions = {}
) => layersOf(browserTailwindHTMLToDesignDocument(html, candidates, options), options)

export const browserTailwindJSXToSceneGraph = (
  input: JSXChild,
  candidates: string | Iterable<string>,
  options: BrowserTailwindToSceneGraphOptions = {}
) => layersOf(browserTailwindJSXToDesignDocument(input, candidates, options), options)
