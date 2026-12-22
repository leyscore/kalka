import { isEqual } from 'es-toolkit/predicate'

import { TEXT_LAYOUT_FIELDS, TEXT_SHAPING_FIELDS } from './fields/text'
import type { SceneNode } from './types'

/** The fields that change which letters are drawn, or where. */
export const GLYPH_AFFECTING_KEYS: ReadonlySet<string> = new Set(TEXT_SHAPING_FIELDS)

const BOX_KEYS: ReadonlySet<string> = new Set(['width', 'height'])

/** The fields a text's cached picture was drawn with: its letters, their look and their box. */
export const TEXT_PICTURE_KEYS: ReadonlySet<string> = new Set([
  ...GLYPH_AFFECTING_KEYS,
  ...BOX_KEYS,
  'textDecoration',
  'fills'
])

/** The fields that a paragraph is laid out again for. */
const REFLOW_KEYS: ReadonlySet<string> = new Set([...GLYPH_AFFECTING_KEYS, ...TEXT_LAYOUT_FIELDS])

/**
 * The caches of a text that an edit makes stale, as further changes that drop them. Both an edit
 * of the graph and the preview of a drag ask here, so that neither leaves behind what the other
 * would drop. A cache that the edit brings itself, like the scaled letters of a resize, stays.
 */
export function textCacheInvalidationChanges(
  node: SceneNode,
  changes: Partial<SceneNode>
): Partial<SceneNode> {
  const dropped: Partial<SceneNode> = {}
  const edited = (Object.keys(changes) as (keyof SceneNode)[]).filter(
    (key) => !isEqual(node[key], changes[key])
  )
  if (node.textPicture && edited.some((key) => TEXT_PICTURE_KEYS.has(key))) {
    dropped.textPicture = null
  }
  if (!edited.some((key) => REFLOW_KEYS.has(key))) return dropped

  if (!('derivedLayout' in changes)) dropped.derivedLayout = null
  // Letters on a path stretch with their box, which its resize takes care of once it is done.
  const onlyStretchesPath = node.textPathData && edited.every((key) => BOX_KEYS.has(key))
  if (node.derivedTextGlyphs && !changes.derivedTextGlyphs && !onlyStretchesPath) {
    // The path goes too: it says where the old letters ran, not the new ones.
    dropped.derivedTextGlyphs = null
    dropped.textPathData = null
  }
  return dropped
}

export function invalidateTextCaches(node: SceneNode, changes: Partial<SceneNode>): void {
  Object.assign(node, textCacheInvalidationChanges(node, changes))
}
