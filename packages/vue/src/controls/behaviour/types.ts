import type { BehaviourKind, BehaviourNumberSettings, InteractionState } from '@kalka/scene-graph'

import type { VariantDefinitionControl } from '#vue/controls/variants'

/** The component property that plays a role in the behaviour, and those that could. */
interface PropertyBinding {
  /** Null until one is chosen. */
  propertyId: string | null
  options: VariantDefinitionControl[]
}

/** A role by its id in the behaviour's contract. */
interface Role {
  id: string
  /** Whether the behaviour does not work without it. */
  required: boolean
}

/** What is on or off, such as a checkbox being checked: a boolean or variant property. */
export interface BehaviourBooleanControl extends Role, PropertyBinding {
  type: 'boolean'
  /** Names of the two variant values, for a set that does not call them true and false. */
  on?: string
  off?: string
}

/** What a text shows, such as the choice of a select: a text property. */
export interface BehaviourTextControl extends Role, PropertyBinding {
  type: 'text'
}

/** A number such as a slider's. Figma has no number property, so the behaviour keeps the range. */
export interface BehaviourNumberControl extends BehaviourNumberSettings {
  id: string
  type: 'number'
}

export type BehaviourValueControl =
  | BehaviourBooleanControl
  | BehaviourTextControl
  | BehaviourNumberControl

/** A piece of the component, such as the list a select opens: a slot. */
export interface BehaviourPartControl extends Role, PropertyBinding {}

/** How the component looks when hovered, pressed and so on: a variant property. */
export interface BehaviourStatesControl extends PropertyBinding {
  /** The variant value of each state that has one. */
  values: Partial<Record<InteractionState, string>>
}

export interface BehaviourControl {
  kind: BehaviourKind
  values: BehaviourValueControl[]
  parts: BehaviourPartControl[]
  states: BehaviourStatesControl
  /** The required roles that nothing plays yet, by id, in the contract's order. */
  missing: string[]
}
