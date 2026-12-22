import type { Fill } from '@kalka/scene-graph'
import { colorToFill } from '@kalka/scene-graph/color'

import { designJSXProp } from '../schema'
import type { ColorInput } from '../values/color'
import { all, asGiven, capitals, numeric, type FieldRule } from './rules'

const has = (value: unknown, ...keys: string[]): boolean =>
  typeof value === 'object' && value !== null && keys.every((key) => key in value)

export function isColorInput(value: unknown): value is ColorInput {
  return typeof value === 'string' || has(value, 'r', 'g', 'b', 'a')
}

const isFill = (value: unknown): value is Fill => has(value, 'type', 'color', 'visible')

/** A paint from what `bg` or an entry of `fills` holds; undefined for what is not a paint. */
function readFill(value: unknown): Fill | undefined {
  if (isFill(value)) return structuredClone(value)
  return isColorInput(value) ? colorToFill(value) : undefined
}

export const fills: FieldRule = (props, fields) => {
  // A `fills` list is the whole answer, even when nothing in it is a paint.
  const written = Array.isArray(props.fills) ? props.fills : [designJSXProp(props, 'bg')]
  const paints = written.map(readFill).filter((paint) => paint !== undefined)
  if (paints.length > 0) fields.fills = paints
}

export const textColor: FieldRule = (props, fields) => {
  if (isColorInput(props.color)) fields.fills = [colorToFill(props.color)]
}

const cornerRadii = all(
  asGiven('roundedTL', 'topLeftRadius'),
  asGiven('roundedTR', 'topRightRadius'),
  asGiven('roundedBL', 'bottomLeftRadius'),
  asGiven('roundedBR', 'bottomRightRadius')
)
const CORNERS = ['roundedTL', 'roundedTR', 'roundedBL', 'roundedBR']

export const corners = all(
  numeric('rounded', 'cornerRadius'),
  (props, fields) => {
    if (CORNERS.some((corner) => props[corner] !== undefined)) fields.independentCorners = true
  },
  cornerRadii,
  asGiven('cornerSmoothing', 'cornerSmoothing')
)

export const appearance = all(
  asGiven('opacity', 'opacity'),
  (props, fields) => {
    const angle = designJSXProp(props, 'rotate')
    if (angle !== undefined) fields.rotation = angle as number
  },
  capitals('blendMode', 'blendMode'),
  (props, fields) => {
    if (props.overflow === 'hidden') fields.clipsContent = true
  }
)
