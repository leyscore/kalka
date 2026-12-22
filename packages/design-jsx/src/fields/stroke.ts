import * as v from 'valibot'

import {
  sortedWidthProfile,
  type SceneNode,
  type Stroke,
  type StrokeBrush
} from '@kalka/scene-graph'

import { designJSXProp } from '../schema'
import { isRecord } from '../validation'
import { readColor, type ColorInput } from '../values/color'
import { all, translate, word, type FieldRule, type Vocabulary } from './rules'

const ALIGNMENTS: Vocabulary<Stroke['align']> = {
  inside: 'INSIDE',
  center: 'CENTER',
  outside: 'OUTSIDE'
}
const CAPS: Vocabulary<SceneNode['strokeCap']> = {
  none: 'NONE',
  round: 'ROUND',
  square: 'SQUARE',
  arrow_lines: 'ARROW_LINES',
  arrow_equilateral: 'ARROW_EQUILATERAL'
}
const JOINS: Vocabulary<SceneNode['strokeJoin']> = {
  miter: 'MITER',
  bevel: 'BEVEL',
  round: 'ROUND'
}

const isStrokeColor = (value: unknown): value is ColorInput =>
  typeof value === 'string' || (isRecord(value) && 'r' in value && 'a' in value)

function readDash(value: unknown): number[] | undefined {
  const lengths = Array.isArray(value) ? value.filter((item) => typeof item === 'number') : []
  return lengths.length === 0 ? undefined : lengths
}

/** One entry of `strokes`. Its words are in lowercase, like `blendMode`'s. */
export interface StrokeInput {
  color: ColorInput
  /** The color's own alpha when left out. */
  opacity?: unknown
  weight?: number | null
  align?: unknown
  dash?: unknown
  cap?: unknown
  join?: unknown
  visible?: boolean | null
}

function readStroke(input: StrokeInput): Stroke {
  const color = readColor(input.color)
  const dashPattern = readDash(input.dash)
  const cap = translate(CAPS, input.cap)
  const join = translate(JOINS, input.join)
  return {
    type: 'SOLID',
    color,
    opacity: typeof input.opacity === 'number' ? input.opacity : color.a,
    visible: input.visible ?? true,
    weight: input.weight ?? 1,
    align: translate(ALIGNMENTS, input.align) ?? 'INSIDE',
    ...(dashPattern && { dashPattern }),
    ...(cap && { cap }),
    ...(join && { join })
  }
}

const isStroke = (value: unknown): value is StrokeInput =>
  isRecord(value) && isStrokeColor(value.color)

/** `strokes` as listed, or the one that `stroke` and the properties named after it describe. */
const strokeList: FieldRule = (props, fields) => {
  if (Array.isArray(props.strokes)) {
    const listed = props.strokes.filter(isStroke)
    if (listed.length > 0) fields.strokes = listed.map(readStroke)
    return
  }
  const color = designJSXProp(props, 'stroke')
  if (!isStrokeColor(color)) return
  const weight = (props.strokeWidth ?? props.borderWidth) as number | undefined
  fields.strokes = [readStroke({ color, weight, align: props.strokeAlign, dash: props.strokeDash })]
}

/** A width for each side. A side left out has none. */
const sideWeights: FieldRule = ({ strokeWeights: sides }, fields) => {
  if (!isRecord(sides)) return
  const weight = (side: string): number => {
    const value = sides[side]
    return typeof value === 'number' ? value : 0
  }
  Object.assign(fields, {
    independentStrokeWeights: true,
    borderTopWeight: weight('top'),
    borderRightWeight: weight('right'),
    borderBottomWeight: weight('bottom'),
    borderLeftWeight: weight('left')
  })
}

const layerDash: FieldRule = (props, fields) => {
  const lengths = readDash(props.dashPattern)
  if (lengths) fields.dashPattern = lengths
}

const amount = v.pipe(v.number(), v.finite())
const setting = v.optional(amount)

/** Points along the stroke, with a width on each side or one split between them. */
const profileSchema = v.array(
  v.union([
    v.object({ position: amount, ascent: amount, descent: amount }),
    v.pipe(
      v.object({ position: amount, width: amount }),
      v.transform(({ position, width }) => {
        const side = width / 2
        return { position, ascent: side, descent: side }
      })
    )
  ])
)

const brushSchema = v.object({
  type: v.picklist(['STRETCH', 'SCATTER']),
  id: v.string(),
  gap: setting,
  wiggle: setting,
  sizeJitter: setting,
  angularJitter: setting,
  rotation: setting,
  reverse: v.optional(v.boolean()),
  seed: setting
})

const widthProfile: FieldRule = (props, fields) => {
  if (props.strokeWidthProfile === undefined) return
  const profile = v.safeParse(profileSchema, props.strokeWidthProfile)
  if (profile.success) fields.strokeWidthProfile = sortedWidthProfile(profile.output)
}

/** A brush set up as a newly picked one is, with the settings JSX gives. */
const brush: FieldRule = ({ strokeBrush: value }, fields) => {
  if (value === undefined) return
  if (value === null || value === 'none') {
    fields.strokeBrush = null
    return
  }
  const given = v.safeParse(brushSchema, value)
  if (!given.success) return
  const plain: Omit<StrokeBrush, 'type' | 'id'> = {
    gap: given.output.type === 'SCATTER' ? 1.5 : 0,
    wiggle: 0,
    sizeJitter: 0,
    angularJitter: 0,
    rotation: 0,
    reverse: false,
    seed: 1
  }
  fields.strokeBrush = { ...plain, ...given.output }
}

export const strokes = all(
  sideWeights,
  // The layer's own cap, join, and dash, for strokes that do not have theirs.
  word('strokeCap', 'strokeCap', CAPS),
  word('strokeJoin', 'strokeJoin', JOINS),
  layerDash,
  strokeList,
  widthProfile,
  brush
)
