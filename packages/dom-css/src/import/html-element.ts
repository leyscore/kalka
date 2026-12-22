import {
  parseHTMLClasses,
  parseHTMLTag,
  WRITTEN_ELEMENT_ATTR,
  type SceneNode
} from '@kalka/scene-graph'

import { defaultTagForNode } from '../export/tags'
import type { DesignElement } from '../types'

/** The classes HTML export writes for extracted inline styles, which are not the layer's own. */
const GENERATED_CLASS = /^op-[0-9a-z]+$/

/** Names the layer an element becomes, as Kalka's own files write it. */
const LAYER_NAME_ATTR = 'data-kalka-name'

/** The name an element's author gave its layer, if any. */
export function authoredLayerName(element: DesignElement): string | undefined {
  return element.attrs[LAYER_NAME_ATTR]?.trim() || undefined
}

/**
 * Keeps the tag and classes an element was written with on the layer read from it: the tag
 * when it is not the one the layer's type gives anyway, so a plain `div` stays tagless, and the
 * name its author gave it. Call it once the layer's type and fills are known, since an image
 * layer's default tag is `img`.
 */
export function applyHTMLElement(node: SceneNode, element: DesignElement): void {
  node.name = authoredLayerName(element) ?? node.name
  const tag = parseHTMLTag(element.tagName)
  node.htmlTag = tag && tag !== defaultTagForNode(node) ? tag : null
  node.htmlClasses = parseHTMLClasses(element.attrs.class).filter(
    (name) => !GENERATED_CLASS.test(name)
  )
  if (WRITTEN_ELEMENT_ATTR in element.attrs)
    node.writtenElement = Number(element.attrs[WRITTEN_ELEMENT_ATTR])
}
