import type { DesignDocument } from '../types'
import type { WebFontFaceResolver } from './page/fonts'
import { fragmentBundle } from './page/fragment'
import { standaloneBundle } from './page/standalone'
import { utilityBundle } from './page/utilities'
import { writtenBundle } from './page/written'

/** How a design is written as HTML; each choice left out takes its default. */
export interface ExportHTMLBundleOptions {
  /** A fragment to paste into a page (the default), or a page of its own. */
  html?: 'fragment' | 'standalone'
  /** Styles as CSS (the default), or as Tailwind utilities. */
  style?: 'inline' | 'tailwind'
  /**
   * Images embedded in the page as Base64 (the default), or linked as files under
   * `<assetBasePath>/images/`, named by their content. SVG written as text, such as pattern tiles
   * and masks, stays in the page either way.
   */
  assets?: 'inline' | 'external'
  /**
   * Resolves font files to include: files beside the page with external assets, embedded in its
   * stylesheet with inline ones; `none` includes no fonts.
   */
  fonts?: 'none' | WebFontFaceResolver
  /** The folder files beside the page go in; `assets` by default. */
  assetBasePath?: string
  /** The `<title>` of a standalone page; none when empty. */
  title?: string
  /**
   * The base styles that make tags and boxes draw as designed: in the page (the default), in a
   * `reset.css` file of their own, or left out for a project that brings its own reset.
   */
  reset?: 'inline' | 'file' | 'none'
  /** Indented HTML and one CSS declaration per line, which renders the same. */
  pretty?: boolean
  /**
   * Move the styles several layers repeat into class rules, which a fragment's `<style>` holds;
   * what is each layer's own stays inline. Default true; false keeps every declaration on its
   * element, for tools that read the HTML layer by layer.
   */
  shareStyles?: boolean
  /** The code the page was written as, to export as it is rather than the document. */
  written?: string
  /** That code with Tailwind utilities in place of its rules, for a page styled with them. */
  utilities?: DesignDocument
}

export type ResolvedBundleOptions = Required<Omit<ExportHTMLBundleOptions, 'written' | 'utilities'>>

export interface ExportHTMLFile {
  path: string
  content: string | Uint8Array
}

export interface ExportHTMLBundle {
  /** The path of the page among `files`. */
  entrypoint: string
  files: ExportHTMLFile[]
}

export async function exportHTMLBundle(
  document: DesignDocument,
  {
    html = 'fragment',
    style = 'inline',
    assets = 'inline',
    fonts = 'none',
    assetBasePath = 'assets',
    title = '',
    reset = 'inline',
    pretty = false,
    shareStyles = true,
    written,
    utilities
  }: ExportHTMLBundleOptions = {}
): Promise<ExportHTMLBundle> {
  const options = { html, style, assets, fonts, assetBasePath, title, reset, pretty, shareStyles }
  if (utilities) return utilityBundle(utilities, document, options)
  if (written !== undefined) return writtenBundle(written, document, options)
  return html === 'standalone'
    ? standaloneBundle(document, options)
    : fragmentBundle(document, options)
}
