import type { DesignDocument } from '#dom-css/types'

import type { ExportHTMLBundle, ExportHTMLFile, ResolvedBundleOptions } from '../bundle'
import { imageFileCollector, relativeURL, replaceHTMLDataImages } from '../images'
import { FontFaceRequests, fontFaceStylesheet } from './fonts'
import { pageHTML } from './standalone'
import { printedCSS, styleTag } from './stylesheet'

/**
 * The page keeps the browser's own styles, which its author counted on, but the margin around a
 * page: the canvas draws none. Its own rules still set one.
 */
const PAGE_CSS = ':where(body){margin:0}'

/** Where what a page needs goes, first in its head so its own styles win over it. */
const HEAD_STARTS = [/<head(?:\s[^>]*)?>/i, /<html(?:\s[^>]*)?>/i, /<!doctype[^>]*>/i]

/** The page with `head` in it, or the page made of code that is only what a body holds. */
function withHead(html: string, head: readonly string[], options: ResolvedBundleOptions): string {
  // A comment can name a tag; what is there keeps its place all the same.
  const code = html.replace(/<!--[\s\S]*?-->/g, (comment) => ' '.repeat(comment.length))
  for (const start of HEAD_STARTS) {
    const found = start.exec(code)
    if (!found) continue
    const at = found.index + found[0].length
    return `${html.slice(0, at)}\n${head.join('\n')}${html.slice(at)}`
  }
  return pageHTML(head, html.trim(), options)
}

/**
 * A page kept as it was written: that code, character for character, with the font files its
 * texts use and, beside it, the images it embeds. `document` is what a browser made of it, which
 * tells the fonts.
 */
export async function writtenBundle(
  html: string,
  document: DesignDocument,
  options: ResolvedBundleOptions
): Promise<ExportHTMLBundle> {
  const { assetBasePath: folder, pretty } = options
  const external = options.assets === 'external'
  const fonts =
    options.fonts === 'none'
      ? []
      : await options.fonts(new FontFaceRequests().addDocument(document).all(), `${folder}/fonts`)
  const fontCSS = await fontFaceStylesheet(
    fonts,
    external ? { from: folder } : { from: '', inline: true }
  )
  const head = [styleTag(PAGE_CSS)]
  const files: ExportHTMLFile[] = []
  if (fontCSS && external) {
    const path = `${folder}/fonts.css`
    head.push(`<link rel="stylesheet" href="${relativeURL(path)}">`)
    files.push({ path, content: printedCSS(fontCSS, pretty) }, ...fonts)
  } else if (fontCSS) {
    head.push(styleTag(printedCSS(fontCSS, pretty)))
  }
  const images = imageFileCollector(folder)
  const body = external ? replaceHTMLDataImages(html, images.linkFrom('')) : html
  const page = { path: 'index.html', content: withHead(body, head, options) }
  return { entrypoint: page.path, files: [page, ...files, ...images.files()] }
}
