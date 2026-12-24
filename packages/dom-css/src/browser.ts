/** Imports for pages: the browser itself parses, styles and lays out what comes in. */
import { mergeCSSText } from './import/css-text'
import { jsxDocument, type JSXChild } from './import/jsx/core'
import { addedCSS, layersOf, type ImportStyles } from './import/pipeline'
import type { ToSceneGraphOptions } from './import/scene-graph'
import {
  createBrowserCSSRuntime,
  parseInert,
  requirePage,
  type BrowserCSSRuntimeOptions
} from './runtime/browser'
import type { DesignDocument } from './types'

export { Fragment, jsx, jsxs } from './import/jsx/core'
export type { JSXChild, JSXElementProps, JSXStyleInput, JSXTag } from './import/jsx/core'

export interface PageImportOptions extends BrowserCSSRuntimeOptions, ImportStyles {
  /** Calls the import off, which then throws the signal's reason. */
  signal?: AbortSignal
}

const HELPERS = 'Browser DOM/CSS helpers require'

/** An import gets a frame to itself unless asked otherwise, so the app's styles stay out of it. */
const isolated = ({ sandbox = 'iframe', document }: BrowserCSSRuntimeOptions) =>
  createBrowserCSSRuntime({ sandbox, document })

/** Reads HTML with the page's own parser, and the styles its engine computes for it. */
export async function browserHTMLToDesignDocument(
  html: string,
  { signal, ...options }: PageImportOptions = {}
): Promise<DesignDocument> {
  signal?.throwIfAborted()
  const page = requirePage(options.document, HELPERS)
  const embedded = parseInert(page, html, HELPERS).querySelectorAll('style')
  const css = mergeCSSText(
    ...Array.from(embedded, (style) => style.textContent),
    await addedCSS(options)
  )
  const runtime = isolated({ ...options, document: page })
  return runtime.computeStyles(runtime.parseHTML(html), css, options.compute)
}

/** The same for JSX, which needs no parsing. */
export const browserJSXToDesignDocument = async (
  drawn: JSXChild,
  options: PageImportOptions = {}
): Promise<DesignDocument> =>
  isolated(options).computeStyles(jsxDocument(drawn), await addedCSS(options), options.compute)

export const browserHTMLToSceneGraph = (
  html: string,
  options: PageImportOptions & ToSceneGraphOptions = {}
) => layersOf(browserHTMLToDesignDocument(html, options), options)

export const browserJSXToSceneGraph = (
  drawn: JSXChild,
  options: PageImportOptions & ToSceneGraphOptions = {}
) => layersOf(browserJSXToDesignDocument(drawn, options), options)
