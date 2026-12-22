import * as v from 'valibot'

import { BEHAVIOUR_KINDS, type InteractionState } from './kinds'

const finite = v.pipe(v.number(), v.finite())
const optionalText = v.optional(v.string())
/** A record keyed by the id of one of the control's values or parts. */
const byId = <T extends v.GenericSchema>(entry: T) => v.record(v.string(), entry)

/** `on` and `off` name the values that mean them when the property is a variant one. */
const booleanBinding = v.object({ propertyId: v.string(), on: optionalText, off: optionalText })
const textBinding = v.object({ propertyId: v.string() })

/** Whether a control can step from `min` to `max`. */
export function isNumberRange({ min, max, step }: Record<'min' | 'max' | 'step', number>): boolean {
  return min < max && step > 0
}

const numberRange = v.pipe(
  v.object({ min: finite, max: finite, step: finite, default: finite }),
  v.check((range) => isNumberRange(range), 'A number value needs max above min and a positive step')
)

/** The variant value that draws each state. One that is left out looks like the control at rest. */
export const interactionStateValues = {
  rest: optionalText,
  hover: optionalText,
  pressed: optionalText,
  focus: optionalText,
  disabled: optionalText
} satisfies Record<InteractionState, unknown>

const interactionStates = v.object({ propertyId: v.string(), ...interactionStateValues })

/** The control a main component works as, and which of its properties and slots play each role. */
export const behaviourSchema = v.object({
  kind: v.picklist(BEHAVIOUR_KINDS),
  booleans: byId(booleanBinding),
  // Behaviours saved before text fields existed have no texts.
  texts: v.optional(byId(textBinding), {}),
  numbers: byId(numberRange),
  parts: byId(v.string()),
  states: v.optional(interactionStates)
})

export type Behaviour = v.InferOutput<typeof behaviourSchema>
export type BehaviourBooleanBinding = v.InferOutput<typeof booleanBinding>
export type BehaviourNumberSettings = v.InferOutput<typeof numberRange>
export type BehaviourInteractionStates = v.InferOutput<typeof interactionStates>
