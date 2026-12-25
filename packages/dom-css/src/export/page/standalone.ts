import type { DesignDocument, DesignElement } from '#dom-css/types'

import { documentCSSClasses, type SceneNode } from '@kalka/scene-graph'

import { animationKeyframesCSS } from '../animations'
import type { ExportHTMLBundle, ExportHTMLFile, ResolvedBundleOptions } from '../bundle'
import { cssClassStylesheet, withClassRules } from '../classes'
import { writeHTML } from '../html'
import {
  imageFileCollector,
  relativeURL,
  replaceDataImages,
  replaceHTMLDataImages
} from '../images'
import { escapeText } from '../markup-text'
import { childIndent } from '../pretty'
import { mediaCSS, shareStyles } from '../sharing'
import { tidyDesignDocument } from '../tidy'
import { FontFaceRequests, fontFaceStylesheet } from './fonts'
import {
  PAGE_RESET_CSS,
  printedCSS,
  RESET_FILE,
  styleTag,
  tailwindCSS,
  usedTokensCSS
} from './stylesheet'

/** How deep a page's body content sits: in `<html>`, then `<body>`. */
const BODY_DEPTH = 2
/** The box several exported roots sit in, each where it is on the page. */
const STAGE_CLASS = 'kalka-canvas'

/** What the page draws, before it is known which files hold it. */
interface PageContent {
  body: string
  css: string
}

/**
 * Several roots as they lie side by side on the canvas, in a box as big as all of them. Inside
 * each, everything keeps the layout the projection wrote. Null for a page that flows: one with a
 * single root, or one that adapts to its window.
 */
function staged(document: DesignDocument): { document: DesignDocument; css: string } | null {
  const elements = document.children.filter((node) => node.type === 'element')
  const responsive = elements.some((element) => element.mediaStyles?.length)
  if (document.children.length < 2 || responsive) return null
  const layers = elements.flatMap(({ sourceSceneNode: layer }) => (layer ? [layer] : []))
  const edge = (pick: (...values: number[]) => number, side: (layer: SceneNode) => number) =>
    layers.length > 0 ? pick(...layers.map(side)) : 0
  const left = edge(Math.min, (layer) => layer.x)
  const top = edge(Math.min, (layer) => layer.y)
  const width = Math.max(1, edge(Math.max, (layer) => layer.x + layer.width) - left)
  const height = Math.max(1, edge(Math.max, (layer) => layer.y + layer.height) - top)
  const place = (element: DesignElement): DesignElement => {
    const layer = element.sourceSceneNode
    if (!layer) return element
    const corner = { left: `${layer.x - left}px`, top: `${layer.y - top}px` }
    return { ...element, inlineStyle: { ...element.inlineStyle, position: 'absolute', ...corner } }
  }
  return {
    document: {
      ...document,
      children: document.children.map((node) => (node.type === 'element' ? place(node) : node))
    },
    css: `.${STAGE_CLASS}{position:relative;width:${width}px;height:${height}px}`
  }
}

/** The body with Tailwind's utilities on its elements, and the stylesheet they compile to. */
async function utilityContent(
  document: DesignDocument,
  layout: { pretty: boolean; depth: number }
): Promise<PageContent> {
  const tidy = tidyDesignDocument(document, { shorthands: false })
  const { html, classes } = writeHTML(tidy, { ...layout, style: 'tailwind' })
  return { body: html, css: await tailwindCSS(classes, await usedTokensCSS(document, 'tailwind')) }
}

/** The document with classes on its elements, and a stylesheet with a rule for each. */
async function classedDocument(
  document: DesignDocument,
  acrossPages = false
): Promise<{ document: DesignDocument; css: string }> {
  const graph = document.sourceGraph
  // The document's classes are rules of their own; each layer's rule then adds what is its own.
  const authored = graph ? documentCSSClasses(graph) : []
  const shared = shareStyles(
    tidyDesignDocument(graph ? withClassRules(graph, document) : document),
    {
      own: 'classes',
      acrossPages,
      reserved: [STAGE_CLASS, ...authored.map(({ name }) => name)]
    }
  )
  const css = [
    await usedTokensCSS(document, 'css'),
    cssClassStylesheet(authored, { compact: true }),
    shared.css,
    mediaCSS(shared.media)
  ]
  return { document: shared.document, css: css.join('') }
}

/** The body with classes on its elements, and the stylesheet they are in. */
async function classContent(
  page: DesignDocument,
  layout: { pretty: boolean; depth: number }
): Promise<PageContent> {
  const { document, css } = await classedDocument(page)
  return { body: writeHTML(document, layout).html, css }
}

/**
 * Each root of a document as a page of its own, all with one stylesheet: what several of them
 * draw alike is one rule there.
 */
export async function drawnPages(
  roots: DesignDocument
): Promise<{ bodies: string[]; css: string }> {
  const { document, css } = await classedDocument(roots, true)
  const bodies = document.children.map(
    (root) => writeHTML({ ...document, children: [root] }, { pretty: true }).html
  )
  return { bodies, css: PAGE_RESET_CSS + css }
}

async function pageContent(
  document: DesignDocument,
  { style, reset, pretty }: ResolvedBundleOptions
): Promise<PageContent> {
  const stage = staged(document)
  const depth = stage ? BODY_DEPTH + 1 : BODY_DEPTH
  const content = style === 'tailwind' ? utilityContent : classContent
  const { body, css } = await content(stage?.document ?? document, { pretty, depth })
  const sheet = [reset === 'inline' ? PAGE_RESET_CSS : '', stage?.css ?? '', css].join('')
  const line = (at: number) => (pretty ? childIndent(at) : '')
  return {
    body: stage
      ? `<div class="${STAGE_CLASS}">${line(depth)}${body}${line(BODY_DEPTH)}</div>`
      : body,
    // Layers that play a preset animation need its keyframes.
    css: sheet + animationKeyframesCSS(body + sheet)
  }
}

/** The page around its body, `head` being what its head has beyond what every page has. */
export function pageHTML(
  head: readonly string[],
  body: string,
  { pretty, title }: ResolvedBundleOptions
): string {
  const line = (depth: number) => (pretty ? childIndent(depth) : '')
  const tags = [
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    ...(title ? [`<title>${escapeText(title)}</title>`] : []),
    ...head
  ]
  // What goes in comes indented to its depth: indenting it here would move text it wraps.
  return [
    `<!doctype html>${line(0)}<html>`,
    `${line(1)}<head>${tags.map((tag) => line(2) + tag).join('')}${line(1)}</head>`,
    `${line(1)}<body>${line(BODY_DEPTH)}${body}${line(1)}</body>`,
    `${line(0)}</html>${line(0)}`
  ].join('')
}

const stylesheetLink = (path: string) => `<link rel="stylesheet" href="${relativeURL(path)}">`

/** A page to open as it is: in one file, or with its images, fonts and styles in a folder. */
export async function standaloneBundle(
  document: DesignDocument,
  options: ResolvedBundleOptions
): Promise<ExportHTMLBundle> {
  const { assetBasePath: folder, pretty } = options
  const external = options.assets === 'external'
  const { body, css } = await pageContent(document, options)
  const fonts =
    options.fonts === 'none'
      ? []
      : await options.fonts(new FontFaceRequests().addDocument(document).all(), `${folder}/fonts`)
  // The stylesheet sits in the asset folder beside the font files, or carries them in itself.
  const fontCSS = await fontFaceStylesheet(
    fonts,
    external ? { from: folder } : { from: '', inline: true }
  )
  const head: string[] = []
  const files: ExportHTMLFile[] = []
  if (options.reset === 'file') {
    const path = external ? `${folder}/${RESET_FILE}` : RESET_FILE
    head.push(stylesheetLink(path))
    files.push({ path, content: printedCSS(PAGE_RESET_CSS, pretty) })
  }
  if (!external) {
    const sheet = fontCSS + css
    if (sheet) head.push(styleTag(printedCSS(sheet, pretty)))
    const page = { path: 'index.html', content: pageHTML(head, body, options) }
    return { entrypoint: page.path, files: [page, ...files] }
  }
  const images = imageFileCollector(folder)
  const linkedBody = replaceHTMLDataImages(body, images.linkFrom(''))
  const sheet = {
    path: `${folder}/kalka.css`,
    content: printedCSS(fontCSS + replaceDataImages(css, images.linkFrom(folder)), pretty)
  }
  head.push(stylesheetLink(sheet.path))
  const page = { path: 'index.html', content: pageHTML(head, linkedBody, options) }
  return { entrypoint: page.path, files: [page, sheet, ...files, ...fonts, ...images.files()] }
}
