import type { DesignDocument, DesignNode } from '#dom-css/types'

import { animationKeyframesCSS } from '../animations'
import type { ExportHTMLBundle, ExportHTMLFile, ResolvedBundleOptions } from '../bundle'
import { writeHTML } from '../html'
import { imageFileCollector, relativeURL, replaceHTMLDataImages } from '../images'
import { fontFaceStylesheet, FontFaceRequests } from './fonts'
import { pageHTML } from './standalone'
import { printedCSS, styleTag, tailwindCSS } from './stylesheet'

const isSheet = (node: DesignNode) => node.type === 'element' && node.tagName === 'style'

/**
 * A page written as HTML with utilities in place of its rules, `drawn` being what a browser made
 * of it. Alone it brings Tailwind's base styles and the CSS of those utilities; as a fragment it
 * is for a project that has both.
 */
export async function utilityBundle(
  page: DesignDocument,
  drawn: DesignDocument,
  options: ResolvedBundleOptions
): Promise<ExportHTMLBundle> {
  const { assetBasePath: folder, pretty } = options
  const external = options.assets === 'external'
  const images = imageFileCollector(folder)
  const linked = (html: string) =>
    external ? replaceHTMLDataImages(html, images.linkFrom('')) : html
  if (options.html !== 'standalone') {
    const content = linked(writeHTML(page, { pretty }).html)
    return { entrypoint: 'index.html', files: [{ path: 'index.html', content }, ...images.files()] }
  }
  const children = page.children.filter((node) => !isSheet(node))
  const { html, classes } = writeHTML({ ...page, children }, { pretty, depth: 2 })
  const own = page.children
    .filter(isSheet)
    .map((node) =>
      node.type === 'element' && node.children[0]?.type === 'text' ? node.children[0].text : ''
    )
    .join('')
  const fonts =
    options.fonts === 'none'
      ? []
      : await options.fonts(new FontFaceRequests().addDocument(drawn).all(), `${folder}/fonts`)
  const fontCSS = await fontFaceStylesheet(
    fonts,
    external ? { from: folder } : { from: '', inline: true }
  )
  const css = (await tailwindCSS(classes, '', true)) + own + animationKeyframesCSS(html)
  const files: ExportHTMLFile[] = []
  const head = [styleTag(printedCSS(external ? css : fontCSS + css, pretty))]
  if (external && fontCSS) {
    const path = `${folder}/fonts.css`
    head.unshift(`<link rel="stylesheet" href="${relativeURL(path)}">`)
    files.push({ path, content: printedCSS(fontCSS, pretty) }, ...fonts)
  }
  const content = linked(pageHTML(head, html, options))
  return {
    entrypoint: 'index.html',
    files: [{ path: 'index.html', content }, ...files, ...images.files()]
  }
}
