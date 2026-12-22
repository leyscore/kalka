import type { DesignDocument, DesignElement, DesignNode } from '#dom-css/types'

import { animationKeyframesCSS } from '../animations'
import type { ExportHTMLBundle, ResolvedBundleOptions } from '../bundle'
import { writeHTML } from '../html'
import { imageFileCollector, replaceHTMLDataImages } from '../images'
import { joinClasses } from '../markup-text'
import { shareStyles } from '../sharing'
import { hasBrowserDefaults, scopedTagResetCSS } from '../tag-reset'
import { tidyDesignDocument } from '../tidy'
import { printedCSS, RESET_FILE, styleTag } from './stylesheet'

/** The class that marks a fragment's roots, which its scoped reset reaches below. */
const ROOT_CLASS = 'kalka-reset'

const needsReset = (node: DesignNode): boolean =>
  node.type === 'element' && (hasBrowserDefaults(node.tagName) || node.children.some(needsReset))

const asRoot = (element: DesignElement): DesignElement => ({
  ...element,
  attrs: { ...element.attrs, class: joinClasses(ROOT_CLASS, element.attrs.class) ?? ROOT_CLASS }
})

/**
 * HTML to paste into another page. Styles several layers repeat are class rules in a `<style>`
 * at its start. When it uses tags the browser styles, such as an `h1`, it comes with the reset
 * that keeps them as designed, scoped to its own marked roots: in that `<style>`, or in a
 * `reset.css` file of its own.
 */
export function fragmentBundle(
  source: DesignDocument,
  options: ResolvedBundleOptions
): ExportHTMLBundle {
  const { style, pretty } = options
  const inline = style === 'inline'
  let document = tidyDesignDocument(source, { shorthands: inline })
  let sharedCSS = ''
  if (inline && options.shareStyles) {
    const shared = shareStyles(document, { own: 'inline', reserved: [ROOT_CLASS] })
    document = shared.document
    sharedCSS = shared.css
  }
  let reset = ''
  if (options.reset !== 'none' && document.children.some(needsReset)) {
    reset = scopedTagResetCSS(`.${ROOT_CLASS}`)
    const children = document.children.map((node) =>
      node.type === 'element' ? asRoot(node) : node
    )
    document = { ...document, children }
  }
  const { html } = writeHTML(document, { style, pretty })
  const separate = options.reset === 'file' ? reset : ''
  const css = printedCSS(
    (separate ? '' : reset) + sharedCSS + animationKeyframesCSS(html + sharedCSS),
    pretty
  )
  const page = css ? [styleTag(css), html].join(pretty ? '\n' : '') : html
  const images = imageFileCollector(options.assetBasePath)
  const content =
    options.assets === 'external' ? replaceHTMLDataImages(page, images.linkFrom('')) : page
  return {
    entrypoint: 'index.html',
    files: [
      { path: 'index.html', content },
      ...(separate ? [{ path: RESET_FILE, content: printedCSS(separate, pretty) }] : []),
      ...images.files()
    ]
  }
}
