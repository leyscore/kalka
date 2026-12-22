import {
  BARE_BODY_CSS,
  embedSheet,
  FRAME_CSS,
  imageDataURL,
  layersByElement,
  offlineCSS,
  STILL_CSS,
  textsInside,
  UNTRANSFORMED_CSS,
  type PageArtboard
} from '@kalka/dom-css/export'
import {
  WRITTEN_ELEMENT_ATTR,
  WRITTEN_PAGE_CSS,
  writtenMarkup,
  type SceneGraph,
  type SceneNode,
  type WrittenHTML
} from '@kalka/scene-graph'

import { resolveHTMLImageReferences } from '#core/tools/html/images'

const EMBED = /<(canvas|embed|object)\b((?:"[^"]*"|'[^']*'|[^'">])*)>/gi

/** The value of an attribute in the source of a tag. */
function attributeIn(source: string, name: string): string | null {
  const found = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, 'i').exec(
    source
  )
  return found?.slice(1).find((value) => value !== undefined) ?? null
}

/** The picture each image layer of the page holds. */
function layerImages(graph: SceneGraph, artboard: SceneNode): Array<[layer: string, url: string]> {
  return graph.flattenTree(artboard.id).flatMap(({ node }): Array<[string, string]> => {
    const hash = node.fills.find((fill) => fill.type === 'IMAGE')?.imageHash
    const bytes = hash ? graph.images.get(hash) : undefined
    return bytes ? [[node.id, imageDataURL(bytes)]] : []
  })
}

/** An artboard kept as the code it was written as, for a page to lay out from that code. */
export function projectCode(
  graph: SceneGraph,
  artboard: SceneNode,
  written: WrittenHTML
): PageArtboard | null {
  const markup = writtenMarkup(written, artboard.width)
  if (markup === undefined) return null
  const { id, width, height } = artboard
  const embeds = Array.from(markup.matchAll(EMBED), ([, tag, attributes]) => ({
    tag: tag.toLowerCase(),
    attribute: (name: string) => attributeIn(attributes, name)
  }))
  return {
    id,
    width,
    height,
    html: offlineCSS(resolveHTMLImageReferences(graph, markup, { shown: true })),
    written: {
      css: FRAME_CSS + STILL_CSS + WRITTEN_PAGE_CSS + embedSheet(embeds),
      bareCSS: artboard.writtenElement === null ? null : BARE_BODY_CSS,
      readingCSS: UNTRANSFORMED_CSS,
      elementAttr: WRITTEN_ELEMENT_ATTR,
      layers: [...layersByElement(graph, artboard)],
      images: layerImages(graph, artboard),
      texts: textsInside(graph, id)
    }
  }
}
