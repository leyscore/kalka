import type { LayoutMode, SceneNode } from '@kalka/scene-graph'

import { designJSXProp } from '../schema'
import { readDirection } from './layout'
import { textColor } from './paint'
import {
  all,
  asGiven,
  asWord,
  capitals,
  inLowercase,
  numeric,
  toggle,
  word,
  type FieldRule,
  type Fields,
  type Props,
  type Vocabulary
} from './rules'

const REGULAR = 400
const WEIGHTS: Vocabulary<number> = { normal: REGULAR, medium: 500, bold: 700 }

const weight: FieldRule = (props, fields) => {
  const value = designJSXProp(props, 'weight')
  if (typeof value === 'number') fields.fontWeight = value
  else if (typeof value === 'string') fields.fontWeight = WEIGHTS[value] ?? REGULAR
}

const family: FieldRule = (props, fields) => {
  const value = designJSXProp(props, 'font')
  if (typeof value === 'string') fields.fontFamily = value
}

const clamping: FieldRule = (props, fields) => {
  if (props.maxLines !== undefined || props.truncate) fields.textTruncation = 'ENDING'
}

const HORIZONTAL: Vocabulary<SceneNode['textAlignHorizontal']> = {
  ...inLowercase('LEFT', 'CENTER', 'RIGHT', 'JUSTIFIED'),
  // What some models write.
  left_align: 'LEFT',
  center_align: 'CENTER',
  right_align: 'RIGHT'
}
const VERTICAL = inLowercase<SceneNode['textAlignVertical']>('TOP', 'CENTER', 'BOTTOM')

const typography = all(
  numeric('size', 'fontSize'),
  family,
  weight,
  toggle('italic', 'italic'),
  textColor,
  asGiven('lineHeight', 'lineHeight'),
  asGiven('letterSpacing', 'letterSpacing'),
  capitals('textDecoration', 'textDecoration'),
  capitals('textCase', 'textCase'),
  asGiven('maxLines', 'maxLines'),
  clamping,
  word('textAlign', 'textAlignHorizontal', HORIZONTAL, 'LEFT'),
  word('textAlignVertical', 'textAlignVertical', VERTICAL, 'TOP')
)

/** The ways a text box follows its text; one that grows both ways goes by its `width`. */
export const AUTO_RESIZE: Vocabulary<SceneNode['textAutoResize']> = {
  ...inLowercase<SceneNode['textAutoResize']>('NONE', 'HEIGHT', 'TRUNCATE'),
  width: 'WIDTH_AND_HEIGHT'
}

/**
 * Which way a text box follows its text. A text whose width comes from its props or its parent
 * wraps in it and grows down; any other is as wide as its longest line. The box starts at the
 * default 100 by 100, so a fixed one here would push open every frame that hugs it.
 */
function autoResize(props: Props, parentLayout: LayoutMode): SceneNode['textAutoResize'] {
  if (props.textAutoResize) return AUTO_RESIZE[asWord(props.textAutoResize)] ?? 'NONE'
  const hasWidth = designJSXProp(props, 'w') !== undefined
  const grows = parentLayout !== 'NONE' && Number(props.grow) > 0
  return hasWidth || grows ? 'HEIGHT' : 'WIDTH_AND_HEIGHT'
}

/** What only a text layer has. */
export function textFields(props: Props, fields: Fields, parentLayout: LayoutMode): void {
  typography(props, fields)
  const direction = readDirection(props.dir)
  if (direction) fields.textDirection = direction
  fields.textAutoResize = autoResize(props, parentLayout)
}
