import type { LayoutMode } from '@kalka/scene-graph'
import { parseCSSNumber } from '@kalka/scene-graph/css'

import { DESIGN_JSX_STYLE_KEYS, designJSXProp } from '../schema'
import { isRecord } from '../validation'
import { boxFields } from './box'
import { effects } from './effects'
import { layoutFields } from './layout'
import { appearance, corners, fills } from './paint'
import { all, type Fields, type Props } from './rules'
import { shape, state } from './state'
import { strokes } from './stroke'
import { textFields } from './text'

export { boxFields } from './box'
export type { Fields, Props } from './rules'

const STYLE_KEYS = Object.entries(DESIGN_JSX_STYLE_KEYS)

function readLength(value: unknown): number | undefined {
  if (typeof value === 'string') return parseCSSNumber(value) ?? undefined
  return typeof value === 'number' ? value : undefined
}

/** The props with what `style` says about properties that are not written themselves. */
function withStyle(props: Props): Props {
  const { style } = props
  if (!isRecord(style)) return props
  const merged: Record<string, unknown> = { ...props }
  for (const [name, keys] of STYLE_KEYS) {
    const styled = keys.find(({ key }) => style[key] !== undefined)
    if (!styled || designJSXProp(props, name) !== undefined) continue
    const value = style[styled.key]
    merged[name] = styled.px ? readLength(value) : value
  }
  return merged
}

const drawing = all(fills, strokes, corners, appearance)
const details = all(shape, effects, state)

/**
 * The scene fields an element's props set, once variables have been replaced by their values.
 * Fields the props say nothing about are absent. `parentLayout` is the layout of the frame it
 * goes in, which decides what filling and coordinates mean.
 */
export function fieldsFromProps(props: Props, isText: boolean, parentLayout: LayoutMode): Fields {
  const given = withStyle(props)
  const fields: Fields = {}
  if (given.name) fields.name = given.name as string
  boxFields(given, fields, parentLayout)
  drawing(given, fields)
  layoutFields(given, fields, isText, parentLayout)
  if (isText) textFields(given, fields, parentLayout)
  details(given, fields)
  return fields
}
