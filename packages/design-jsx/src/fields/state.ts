import type { ConstraintType, SceneNode } from '@kalka/scene-graph'

import { isRecord } from '../validation'
import {
  all,
  asGiven,
  asWord,
  finite,
  toggle,
  translate,
  type FieldRule,
  type Vocabulary
} from './rules'

const CONSTRAINTS: Vocabulary<ConstraintType> = {
  min: 'MIN',
  center: 'CENTER',
  max: 'MAX',
  stretch: 'STRETCH',
  scale: 'SCALE'
}

/** `{ horizontal, vertical }`, as Figma's object of that name with its values in lowercase. */
const constraints: FieldRule = (props, fields) => {
  if (!isRecord(props.constraints)) return
  const across = translate(CONSTRAINTS, props.constraints.horizontal)
  const down = translate(CONSTRAINTS, props.constraints.vertical)
  if (across) fields.horizontalConstraint = across
  if (down) fields.verticalConstraint = down
}

const MASKS: Vocabulary<SceneNode['maskType']> = { luminance: 'LUMINANCE', vector: 'VECTOR' }

const mask: FieldRule = (props, fields) => {
  if (!props.mask) return
  fields.isMask = true
  fields.maskType = MASKS[asWord(props.mask)] ?? 'ALPHA'
}

/** Whether a layer shows, can be edited, masks, and how its size may change. */
export const state = all(
  toggle('visible', 'visible'),
  toggle('locked', 'locked'),
  constraints,
  finite('minW', 'minWidth'),
  finite('maxW', 'maxWidth'),
  finite('minH', 'minHeight'),
  finite('maxH', 'maxHeight'),
  mask
)

/** The points of a star or polygon; `pointCount` is Figma's name and wins. */
export const shape = all(
  asGiven('points', 'pointCount'),
  asGiven('pointCount', 'pointCount'),
  asGiven('innerRadius', 'starInnerRadius')
)
