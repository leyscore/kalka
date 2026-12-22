import type { LayoutMode, SceneNode } from '@kalka/scene-graph'

import type { PenNode } from './document'
import type { LayerFields } from './paint'
import type { PenVariables } from './variables'

const WEIGHTS = new Map<string | undefined, number>([
  ['thin', 100],
  ['extralight', 200],
  ['light', 300],
  ['medium', 500],
  ['semibold', 600],
  ['bold', 700],
  ['extrabold', 800],
  ['black', 900]
])
const REGULAR = 400

const ALIGNS = new Map<string | undefined, SceneNode['textAlignHorizontal']>([
  ['center', 'CENTER'],
  ['right', 'RIGHT'],
  ['end', 'RIGHT'],
  ['justified', 'JUSTIFIED']
])
const VERTICAL_ALIGNS = new Map<string | undefined, SceneNode['textAlignVertical']>([
  ['center', 'CENTER'],
  ['bottom', 'BOTTOM'],
  ['end', 'BOTTOM']
])

const DEFAULT_SIZE = 14
const DEFAULT_LINE = 1.2
/** Line heights below this are multiples of the font size; those above are pixels. */
const LARGEST_MULTIPLE = 5
/** About how wide a character is, for its font size, before the text is measured. */
const CHARACTER_WIDTH = 0.65

/** The words and the font: an icon is its name written in an icon font. */
function wording(node: PenNode, variables: PenVariables) {
  if (node.type === 'icon_font')
    return {
      text: node.iconFontName ?? '',
      fontFamily: node.iconFontFamily ?? 'Material Symbols Sharp',
      weight: node.fontWeight ?? node.weight
    }
  return {
    text: node.content ?? '',
    fontFamily: node.fontFamily ? variables.text(node.fontFamily) : 'Inter',
    weight: node.fontWeight
  }
}

export function textFields(
  node: PenNode,
  container: LayoutMode,
  variables: PenVariables
): LayerFields {
  const { text, fontFamily, weight } = wording(node, variables)
  const { fontSize = DEFAULT_SIZE, letterSpacing, textGrowth } = node
  const fields: LayerFields = {
    text,
    fontFamily,
    fontSize,
    fontWeight: typeof weight === 'number' ? weight : (WEIGHTS.get(weight) ?? REGULAR),
    textAlignHorizontal: ALIGNS.get(node.textAlign) ?? 'LEFT',
    textAlignVertical: VERTICAL_ALIGNS.get(node.textAlignVertical) ?? 'TOP',
    textAutoResize: textGrowth === 'fixed-width' ? 'HEIGHT' : 'WIDTH_AND_HEIGHT',
    boundVariables: variables.bindings({ fontFamily: node.fontFamily })
  }
  if (letterSpacing !== undefined) fields.letterSpacing = letterSpacing
  let line = node.lineHeight
  if (line !== undefined && line < LARGEST_MULTIPLE) line *= fontSize
  if (line !== undefined) fields.lineHeight = line

  if (node.width === undefined) {
    // A layout without a text engine keeps the stored size, so it starts from the content.
    fields.width = text.length * fontSize * CHARACTER_WIDTH
    if (container === 'NONE' && !textGrowth) {
      fields.textAutoResize = 'NONE'
      fields.height = line || fontSize * DEFAULT_LINE
    }
  }
  return fields
}
