import type { CSSFontFaceRule } from '@acemir/cssom'
import { fromUint8Array } from 'js-base64'
import { parseFragment, type DefaultTreeAdapterTypes } from 'parse5'

import { documentCSSClasses, normalizeFontFamily } from '@kalka/scene-graph'

import { tokenStylesheet, type TokenStylesheetFormat } from '../tokens/stylesheet'
import type { DesignDocument, DesignElement, DesignNode } from '../types'
import { animationKeyframesCSS } from './animations'
import { cssClassStylesheet, withClassRules } from './classes'
import { escapeText, mergeClassNames, serializeHTML, splitWhitespace } from './html'
import { imageFileCollector, relativeURL, replaceDataImages, replaceHTMLDataImages } from './images'
import { childIndent, prettyCSS } from './pretty'
import { mediaCSS, shareStyles } from './sharing'
import { hasBrowserDefaults, HTML_TAG_RESET_CSS, scopedTagResetCSS } from './tag-reset'
import { tidyDesignDocument } from './tidy'

/** A font face the exported text uses. */
export interface WebFontFaceRequest {
  family: string
  weight: number
  style?: 'normal' | 'italic'
}

/** A font file to ship next to the page, described as an `@font-face` rule. */
export interface WebFontFaceAsset {
  family: string
  weight: string | number | [number, number]
  style: string
  display?: string
  stretch?: string
  unicodeRange?: string[]
  format: 'woff2' | 'woff' | 'opentype' | 'truetype'
  path: string
  content: Uint8Array
}

/** Finds font files for the requested faces; paths start with `assetBasePath`. */
export type WebFontFaceResolver = (
  fonts: WebFontFaceRequest[],
  assetBasePath: string
) => Promise<WebFontFaceAsset[]>

export interface ExportHTMLBundleOptions {
  html?: 'fragment' | 'standalone'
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
}

export interface ExportHTMLFile {
  path: string
  content: string | Uint8Array
}

export interface ExportHTMLBundle {
  entrypoint: string
  files: ExportHTMLFile[]
}

interface StandaloneBounds {
  minX: number
  minY: number
  width: number
  height: number
}

type ParseNode = DefaultTreeAdapterTypes.Node
type ParseParent = DefaultTreeAdapterTypes.ParentNode
type ParseElement = DefaultTreeAdapterTypes.Element

const RESET_CSS = `*,*::before,*::after{box-sizing:border-box}html,body{margin:0;padding:0}body{font-family:system-ui,sans-serif;background:#fff}${HTML_TAG_RESET_CSS}`
const RESET_FILE = 'reset.css'
/** How deep a page's body content sits: in `<html>`, then `<body>`. */
const BODY_DEPTH = 2
/** The box several exported roots sit in, each where it is on the page. */
const STAGE_CLASS = 'kalka-canvas'

function cssText(css: string, pretty: boolean): string {
  return pretty && css ? prettyCSS(css) : css
}

/** A page around its body, the stylesheets its head names, each on its line when pretty. */
function pageHTML(
  head: readonly string[],
  body: string,
  { pretty, title }: { pretty: boolean; title: string }
): string {
  const meta = [
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    ...(title ? [`<title>${escapeText(title)}</title>`] : [])
  ]
  if (!pretty)
    return `<!doctype html><html><head>${[...meta, ...head].join('')}</head><body>${body}</body></html>`
  const indent = (lines: readonly string[]) => lines.map((line) => `    ${line}`).join('\n')
  // The body comes indented to its depth: indenting its lines again would move text it wraps.
  return `<!doctype html>\n<html>\n  <head>\n${indent([...meta, ...head])}\n  </head>\n  <body>${childIndent(BODY_DEPTH)}${body}\n  </body>\n</html>\n`
}

/**
 * A root placed where it sits on the page, when several are exported side by side. Everything
 * inside it keeps the layout the projection wrote: flex for auto layout, absolute positions only
 * inside frames laid out freely.
 */
function placedRoot(node: DesignElement, origin: StandaloneBounds): DesignElement {
  const source = node.sourceSceneNode
  if (!source) return node
  return {
    ...node,
    inlineStyle: {
      ...node.inlineStyle,
      position: 'absolute',
      left: `${source.x - origin.minX}px`,
      top: `${source.y - origin.minY}px`
    }
  }
}

function nodeBounds(node: DesignNode): StandaloneBounds | undefined {
  if (node.type === 'text' || !node.sourceSceneNode) return undefined
  return {
    minX: node.sourceSceneNode.x,
    minY: node.sourceSceneNode.y,
    width: node.sourceSceneNode.width,
    height: node.sourceSceneNode.height
  }
}

function standaloneSize(document: DesignDocument): StandaloneBounds {
  const bounds = document.children
    .map(nodeBounds)
    .filter((value): value is NonNullable<typeof value> => value !== undefined)
  const minX = bounds.length > 0 ? Math.min(...bounds.map((bound) => bound.minX)) : 0
  const minY = bounds.length > 0 ? Math.min(...bounds.map((bound) => bound.minY)) : 0
  const maxX = bounds.length > 0 ? Math.max(...bounds.map((bound) => bound.minX + bound.width)) : 1
  const maxY = bounds.length > 0 ? Math.max(...bounds.map((bound) => bound.minY + bound.height)) : 1
  return { minX, minY, width: Math.max(1, maxX - minX), height: Math.max(1, maxY - minY) }
}

/** Several roots keep their places on the page; a single root or a responsive page flows. */
function standaloneDocument(document: DesignDocument, size: StandaloneBounds): DesignDocument {
  if (document.children.length < 2 || isResponsiveDocument(document)) return document
  return {
    ...document,
    children: document.children.map((node) =>
      node.type === 'element' ? placedRoot(node, size) : node
    )
  }
}

function isResponsiveDocument(document: DesignDocument): boolean {
  return document.children.some(
    (node) => node.type === 'element' && (node.mediaStyles?.length ?? 0) > 0
  )
}

function isElement(node: ParseNode): node is ParseElement {
  return 'attrs' in node && 'tagName' in node
}

function walkParseTree(node: ParseNode | ParseParent, visit: (node: ParseElement) => void): void {
  if (isElement(node)) visit(node)
  if ('childNodes' in node) {
    for (const child of node.childNodes) walkParseTree(child, visit)
  }
}

function classNamesFromHTML(html: string): string[] {
  const fragment = parseFragment(html)
  const classes = new Set<string>()
  walkParseTree(fragment, (element) => {
    const classAttr = element.attrs.find((attr) => attr.name === 'class')
    if (!classAttr) return
    for (const className of splitWhitespace(classAttr.value)) classes.add(className)
  })
  return [...classes]
}

/**
 * The stylesheet for the tokens the document references, in the format the page needs: plain
 * custom properties for inline styles, `@theme` for Tailwind, so token utilities compile.
 */
async function tokenCSS(document: DesignDocument, format: TokenStylesheetFormat): Promise<string> {
  const { tokens, sourceGraph } = document
  if (!tokens || !sourceGraph || tokens.used.size === 0) return ''
  const variables = tokens.stylesheetVariables()
  const { css } = await tokenStylesheet(sourceGraph, {
    format,
    include: (variable) => variables.has(variable.id)
  })
  return css
}

async function compileTailwindClasses(classNames: string[], tokens: string): Promise<string> {
  if (classNames.length === 0) return ''
  const [{ compile }, { readFile }] = await Promise.all([
    import('tailwindcss'),
    import(/* @vite-ignore */ 'node:fs/promises')
  ])
  const [themeCSS, utilitiesCSS] = await Promise.all([
    readFile(new URL(import.meta.resolve('tailwindcss/theme.css')), 'utf8'),
    readFile(new URL(import.meta.resolve('tailwindcss/utilities.css')), 'utf8')
  ])
  const compiler = await compile(`${themeCSS}\n${tokens}\n${utilitiesCSS}`)
  return compiler.build(classNames)
}

function stripFontFamilyQuotes(value: string): string {
  if (value.length < 2) return value
  const first = value[0]
  const last = value[value.length - 1]
  if ((first === '"' && last === '"') || (first === "'" && last === "'")) return value.slice(1, -1)
  return value
}

function firstFontFamily(value: string): string {
  const commaIndex = value.indexOf(',')
  const raw = commaIndex !== -1 ? value.slice(0, commaIndex) : value
  return stripFontFamilyQuotes(raw.trim())
}

function collectFontRequests(node: DesignNode, fonts: Map<string, WebFontFaceRequest>): void {
  if (node.type === 'text') return
  const source = node.sourceSceneNode
  if (source?.type === 'TEXT') {
    const family = normalizeFontFamily(firstFontFamily(source.fontFamily))
    const style = source.italic ? 'italic' : 'normal'
    const key = `${family}|${source.fontWeight}|${style}`
    fonts.set(key, { family, weight: source.fontWeight, style })
  }
  for (const child of node.children) collectFontRequests(child, fonts)
}

function serializeFontWeight(weight: string | number | [number, number]): string {
  return Array.isArray(weight) ? weight.join(' ') : String(weight)
}

const FONT_MEDIA_TYPES: Record<WebFontFaceAsset['format'], string> = {
  woff2: 'font/woff2',
  woff: 'font/woff',
  opentype: 'font/otf',
  truetype: 'font/ttf'
}

/**
 * A font's URL relative to the stylesheet's folder `from`, which the asset's path may start with,
 * or its file as a `data:` URL when `inline`.
 */
function fontSourceValue(asset: WebFontFaceAsset, from: string, inline = false): string {
  if (inline) {
    const url = `data:${FONT_MEDIA_TYPES[asset.format]};base64,${fromUint8Array(asset.content)}`
    return `url(${JSON.stringify(url)}) format(${JSON.stringify(asset.format)})`
  }
  const path =
    from && asset.path.startsWith(`${from}/`) ? asset.path.slice(from.length + 1) : asset.path
  const url = new URL(path, 'file:///')
  const escapedPath = url.pathname.slice(1)
  return ['url(', JSON.stringify(escapedPath), ') format(', JSON.stringify(asset.format), ')'].join(
    ''
  )
}

interface FontFaceCSSOptions {
  /** The folder the stylesheet is in, which font paths are written relative to. */
  from: string
  /** `font-display` for every face, rather than each face's own. */
  display?: string
  /** Each font's file in its rule, for a page that ships as one file. */
  inline?: boolean
}

function fontFaceCSS(
  FontFaceRule: typeof CSSFontFaceRule,
  asset: WebFontFaceAsset,
  options: FontFaceCSSOptions
): string {
  const rule = new FontFaceRule()
  rule.style.setProperty('font-family', JSON.stringify(asset.family))
  rule.style.setProperty('src', fontSourceValue(asset, options.from, options.inline))
  rule.style.setProperty('font-weight', serializeFontWeight(asset.weight))
  rule.style.setProperty('font-style', asset.style)
  rule.style.setProperty('font-display', options.display ?? asset.display ?? 'swap')
  if (asset.stretch) rule.style.setProperty('font-stretch', asset.stretch)
  if (asset.unicodeRange && asset.unicodeRange.length > 0) {
    rule.style.setProperty('unicode-range', asset.unicodeRange.join(','))
  }
  return rule.cssText
}

/** Every font face a document's text uses, once each. */
export function designFontRequests(document: DesignDocument): WebFontFaceRequest[] {
  const requests = new Map<string, WebFontFaceRequest>()
  for (const child of document.children) collectFontRequests(child, requests)
  return [...requests.values()]
}

/** `@font-face` rules for font files, as a stylesheet in the folder `options.from`. */
export async function fontFaceStylesheet(
  assets: readonly WebFontFaceAsset[],
  options: FontFaceCSSOptions
): Promise<string> {
  if (assets.length === 0) return ''
  // Loaded only when fonts ship as files; the CSS object model is not bundled for browsers.
  const cssom = await import('@acemir/cssom')
  return assets.map((asset) => fontFaceCSS(cssom.CSSFontFaceRule, asset, options)).join('')
}

async function fontFaceAssets(
  document: DesignDocument,
  options: Required<ExportHTMLBundleOptions>
): Promise<{ css: string; files: ExportHTMLFile[] }> {
  if (options.fonts === 'none') return { css: '', files: [] }
  const assets = await options.fonts(designFontRequests(document), `${options.assetBasePath}/fonts`)
  // A page that ships as one file carries its fonts in its own stylesheet.
  if (options.assets !== 'external')
    return { css: await fontFaceStylesheet(assets, { from: '', inline: true }), files: [] }
  // The stylesheet sits in the asset folder beside the font files.
  return {
    css: await fontFaceStylesheet(assets, { from: options.assetBasePath }),
    files: assets
  }
}

function stylesheetLink(path: string): string {
  return `<link rel="stylesheet" href="${relativeURL(path)}">`
}

function styleTag(css: string): string {
  return css ? `<style>${css}</style>` : ''
}

async function exportStandaloneHTML(
  document: DesignDocument,
  options: Required<ExportHTMLBundleOptions>
): Promise<ExportHTMLBundle> {
  const size = standaloneSize(document)
  const doc = standaloneDocument(document, size)
  // Several roots sit in a box of their bounds; a single root or a responsive page flows.
  const placed = doc !== document
  const stageCSS = placed
    ? `.${STAGE_CLASS}{position:relative;width:${size.width}px;height:${size.height}px}`
    : ''
  let body: string
  const reset = options.reset === 'inline' ? RESET_CSS : ''
  let css = `${reset}${stageCSS}`
  const serialize = { pretty: options.pretty, depth: placed ? BODY_DEPTH + 1 : BODY_DEPTH }

  if (options.style === 'tailwind') {
    body = serializeHTML(tidyDesignDocument(doc, { shorthands: false }), {
      ...serialize,
      style: 'tailwind'
    })
    css += await compileTailwindClasses(
      classNamesFromHTML(body),
      await tokenCSS(document, 'tailwind')
    )
  } else {
    css += await tokenCSS(document, 'css')
    // The document's classes are rules of their own; each layer's rule then adds what is its own.
    const graph = document.sourceGraph
    const classed = tidyDesignDocument(graph ? withClassRules(graph, doc) : doc)
    if (graph) css += cssClassStylesheet(documentCSSClasses(graph), { compact: true })
    const shared = shareStyles(classed, {
      own: 'classes',
      reserved: [
        STAGE_CLASS,
        ...(graph ? documentCSSClasses(graph).map((cssClass) => cssClass.name) : [])
      ]
    })
    body = serializeHTML(shared.document, serialize)
    css += shared.css + mediaCSS(shared.media)
  }
  // Layers that play a preset animation need its keyframes.
  css += animationKeyframesCSS(body + css)
  if (placed)
    body = options.pretty
      ? `<div class="${STAGE_CLASS}">${childIndent(BODY_DEPTH + 1)}${body}${childIndent(BODY_DEPTH)}</div>`
      : `<div class="${STAGE_CLASS}">${body}</div>`

  const external = options.assets === 'external'
  const resetPath = external ? `${options.assetBasePath}/${RESET_FILE}` : RESET_FILE
  const resetFiles: ExportHTMLFile[] =
    options.reset === 'file'
      ? [{ path: resetPath, content: cssText(RESET_CSS, options.pretty) }]
      : []
  const resetLink = resetFiles.length > 0 ? [stylesheetLink(resetPath)] : []

  if (external) {
    const fonts = await fontFaceAssets(document, options)
    const images = imageFileCollector(options.assetBasePath)
    const pageBody = replaceHTMLDataImages(body, images.linkFrom(''))
    // The stylesheet sits in the asset folder, so its images are linked from there.
    const pageCSS = replaceDataImages(css, images.linkFrom(options.assetBasePath))
    const cssPath = `${options.assetBasePath}/kalka.css`
    const html = pageHTML([...resetLink, stylesheetLink(cssPath)], pageBody, options)
    return {
      entrypoint: 'index.html',
      files: [
        { path: 'index.html', content: html },
        { path: cssPath, content: cssText(`${fonts.css}${pageCSS}`, options.pretty) },
        ...resetFiles,
        ...fonts.files,
        ...images.files()
      ]
    }
  }

  const fonts = await fontFaceAssets(document, options)
  css = `${fonts.css}${css}`
  const style = css ? [styleTag(cssText(css, options.pretty))] : []
  const html = pageHTML([...resetLink, ...style], body, options)
  return { entrypoint: 'index.html', files: [{ path: 'index.html', content: html }, ...resetFiles] }
}

export async function exportHTMLBundle(
  document: DesignDocument,
  options: ExportHTMLBundleOptions = {}
): Promise<ExportHTMLBundle> {
  const resolvedOptions: Required<ExportHTMLBundleOptions> = {
    html: options.html ?? 'fragment',
    style: options.style ?? 'inline',
    assets: options.assets ?? 'inline',
    fonts: options.fonts ?? 'none',
    assetBasePath: options.assetBasePath ?? 'assets',
    title: options.title ?? '',
    reset: options.reset ?? 'inline',
    pretty: options.pretty ?? false,
    shareStyles: options.shareStyles ?? true
  }

  if (resolvedOptions.html === 'standalone') return exportStandaloneHTML(document, resolvedOptions)

  return fragmentBundle(
    tidyDesignDocument(document, { shorthands: resolvedOptions.style !== 'tailwind' }),
    resolvedOptions
  )
}

/** The class that marks a fragment's roots, which its scoped reset reaches below. */
const FRAGMENT_ROOT_CLASS = 'kalka-reset'

function usesBrowserDefaults(node: DesignNode): boolean {
  if (node.type === 'text') return false
  return hasBrowserDefaults(node.tagName) || node.children.some(usesBrowserDefaults)
}

/** The roots of a fragment marked for its scoped reset. */
function markedRoots(document: DesignDocument): DesignDocument {
  return {
    ...document,
    children: document.children.map((node) =>
      node.type === 'element'
        ? {
            ...node,
            attrs: {
              ...node.attrs,
              class: mergeClassNames(FRAGMENT_ROOT_CLASS, node.attrs.class) ?? FRAGMENT_ROOT_CLASS
            }
          }
        : node
    )
  }
}

/**
 * HTML to paste into another page. Styles several layers repeat are class rules in a `<style>`
 * at its start. When it uses tags the browser styles, such as an `h1`, it comes with the reset
 * that keeps them as designed, scoped to its own marked roots: in that `<style>`, or in a
 * `reset.css` file of its own.
 */
function fragmentBundle(
  document: DesignDocument,
  options: Required<ExportHTMLBundleOptions>
): ExportHTMLBundle {
  const serialize = { style: options.style, pretty: options.pretty }
  const shared =
    options.style === 'inline' && options.shareStyles
      ? shareStyles(document, { own: 'inline', reserved: [FRAGMENT_ROOT_CLASS] })
      : { document, css: '' }
  const resets = options.reset !== 'none' && shared.document.children.some(usesBrowserDefaults)
  const html = serializeHTML(resets ? markedRoots(shared.document) : shared.document, serialize)
  const reset = resets ? scopedTagResetCSS(`.${FRAGMENT_ROOT_CLASS}`) : ''
  const resetFile = reset && options.reset === 'file'
  const keyframes = animationKeyframesCSS(html + shared.css)
  const pageCSS = cssText(`${resetFile ? '' : reset}${shared.css}${keyframes}`, options.pretty)
  const separator = options.pretty ? '\n' : ''
  const page = pageCSS ? `${styleTag(pageCSS)}${separator}${html}` : html
  const images = imageFileCollector(options.assetBasePath)
  const files: ExportHTMLFile[] = [
    {
      path: 'index.html',
      content:
        options.assets === 'external' ? replaceHTMLDataImages(page, images.linkFrom('')) : page
    }
  ]
  if (resetFile) files.push({ path: RESET_FILE, content: cssText(reset, options.pretty) })
  return { entrypoint: 'index.html', files: [...files, ...images.files()] }
}
