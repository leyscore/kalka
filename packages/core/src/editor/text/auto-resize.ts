import { TEXT_METRIC_FIELDS, type SceneNode } from '@kalka/scene-graph'

import { estimateTextSize, getTextMeasurer } from '#core/layout/text-measurement'

/** What gives a text that sizes itself another width. */
const WIDTH_FIELDS: ReadonlySet<string> = new Set([...TEXT_METRIC_FIELDS, 'textAutoResize'])

/** What gives it another height: all that, and what changes its lines. */
const HEIGHT_FIELDS: ReadonlySet<string> = new Set([
  ...WIDTH_FIELDS,
  'width',
  'lineHeight',
  'maxLines'
])

type SizeChanges = Partial<
  Pick<SceneNode, 'width' | 'height' | 'derivedLayout' | 'derivedTextGlyphs'>
>

/**
 * The size a text layer that sizes itself takes with these changes. A text on a path is left
 * alone: its glyphs are laid out along the curve, by `pathTextEditChanges`, and measuring it as a
 * paragraph would drop them.
 */
export function textAutoResizeChanges(
  layer: SceneNode | undefined,
  changes: Partial<SceneNode>
): SizeChanges {
  if (layer?.type !== 'TEXT' || layer.textPathData) return {}
  const changed = Object.keys(changes)
  if (!changed.some((field) => HEIGHT_FIELDS.has(field))) return {}

  const text = { ...layer, ...changes }
  const growsWide = text.textAutoResize === 'WIDTH_AND_HEIGHT'
  if (!growsWide && text.textAutoResize !== 'HEIGHT') return {}
  const room = growsWide ? undefined : text.width
  const size = getTextMeasurer()?.(text, room) ?? estimateTextSize(text, room)

  const resized: SizeChanges = { derivedLayout: null, derivedTextGlyphs: null }
  if (growsWide && size.width > 0 && changed.some((field) => WIDTH_FIELDS.has(field)))
    resized.width = size.width
  if (size.height > 0) resized.height = size.height
  return resized
}
