import type { Effect } from '@kalka/scene-graph'
import { parseCSSShadows } from '@kalka/scene-graph/css'

import { isRecord } from '../validation'
import { layerBlur } from '../values/effects'
import type { FieldRule } from './rules'

const isEffect = (value: unknown): value is Effect =>
  isRecord(value) && 'type' in value && 'radius' in value && 'visible' in value

/** The `effects` listed, then the shadows of a CSS `shadow`, then a `blur` of the layer. */
export const effects: FieldRule = (props, fields) => {
  const listed = Array.isArray(props.effects) ? props.effects.filter(isEffect) : []
  const drawn = structuredClone(listed)
  if (typeof props.shadow === 'string') drawn.push(...parseCSSShadows(props.shadow))
  if (typeof props.blur === 'number') drawn.push(layerBlur(props.blur))
  if (drawn.length > 0) fields.effects = drawn
}
