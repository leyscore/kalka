import type { LayoutMode } from '@kalka/scene-graph'

import { designJSXProp } from '../schema'
import { all, asGiven, numeric, type Fields, type Props } from './rules'

const size = all(numeric('w', 'width'), numeric('h', 'height'))
const offset = all(asGiven('x', 'x'), asGiven('y', 'y'), asGiven('top', 'y'), asGiven('left', 'x'))
const OFFSET_PROPS = ['x', 'y', 'top', 'left']

/**
 * Makes a layer take the room its parent has along one axis: a share of what is left along the
 * way the parent runs, a stretch across it. Outside a layout, which has no such ways, both.
 */
function fillAxis(fields: Fields, along: boolean, across: boolean): void {
  if (along || !across) fields.layoutGrow = 1
  if (across || !along) fields.layoutAlignSelf = 'STRETCH'
}

/** Size and place, as elements and icons both take them, for a child of a `parentLayout` frame. */
export function boxFields(props: Props, fields: Fields, parentLayout: LayoutMode): void {
  size(props, fields)
  // A grid places its children like a row does.
  const inRow = parentLayout === 'HORIZONTAL' || parentLayout === 'GRID'
  const inColumn = parentLayout === 'VERTICAL'
  if (designJSXProp(props, 'w') === 'fill') fillAxis(fields, inRow, inColumn)
  if (designJSXProp(props, 'h') === 'fill') fillAxis(fields, inColumn, inRow)

  offset(props, fields)
  // Coordinates mean nothing to a layout, so giving some takes the layer out of it.
  const placed = parentLayout !== 'NONE' && OFFSET_PROPS.some((prop) => props[prop] !== undefined)
  if (placed || props.position === 'absolute') fields.layoutPositioning = 'ABSOLUTE'
}
