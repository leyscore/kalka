/** The interaction states a control can show: each is one value of the same variant property. */
export const INTERACTION_STATES = ['rest', 'hover', 'pressed', 'focus', 'disabled'] as const

export type InteractionState = (typeof INTERACTION_STATES)[number]

/**
 * What a control's value holds. A boolean follows a variant or boolean property of the component
 * and a text its text property. Figma has no property for a number, so the behaviour keeps one
 * itself, with its range. A choice is the active item of a slot, at first the first one.
 */
export type BehaviourValueType = 'boolean' | 'text' | 'number' | 'choice'

/** A piece of the control's state, which preview reads and changes. */
export interface BehaviourValueContract {
  id: string
  type: BehaviourValueType
  /** Whether the behaviour is incomplete until a property is bound to this value. */
  required: boolean
}

/** What a part's slot can hold beyond a single layer. */
interface PartContents {
  /** Each layer in the slot is an instance with a behaviour of its own, that the control drives. */
  items?: boolean
  /** The Reka UI part that each layer in the slot plays, such as the trigger of a tab. */
  children?: string
}

/** A Reka UI part of the control. It is bound to a slot property, never to a layer by its name. */
export interface BehaviourPartContract extends PartContents {
  id: string
  required: boolean
}

export interface BehaviourContract {
  values: BehaviourValueContract[]
  parts: BehaviourPartContract[]
}

const needs = (id: string, type: BehaviourValueType) => ({ id, type, required: true })
const takes = (id: string, type: BehaviourValueType) => ({ id, type, required: false })
const needsPart = (id: string, contents?: PartContents) => ({ id, required: true, ...contents })
const takesPart = (id: string, contents?: PartContents) => ({ id, required: false, ...contents })

const DISABLED = takes('disabled', 'boolean')
/** On or off, with one part that shows which. */
const checkable = (part: string) => ({
  values: [needs('value', 'boolean'), DISABLED],
  parts: [takesPart(part)]
})
/** Text to type over. `filled` tells the empty field, drawn with its placeholder, from the rest. */
const TYPED_TEXT = {
  values: [needs('value', 'text'), takes('filled', 'boolean'), DISABLED],
  parts: []
}
/** A slot full of controls, such as radios, that work as one. */
const GROUP = {
  values: [DISABLED],
  parts: [needsPart('items', { items: true, children: 'item' })]
}

/** The controls a main component can behave as, after Reka UI, in the order of the picker. */
const CONTROLS = {
  button: { values: [DISABLED], parts: [] },
  textField: TYPED_TEXT,
  textarea: TYPED_TEXT,
  numberField: {
    values: [takes('value', 'number'), needs('text', 'text'), DISABLED],
    parts: [takesPart('increment'), takesPart('decrement')]
  },
  toggle: { values: [needs('value', 'boolean'), DISABLED], parts: [] },
  switch: checkable('thumb'),
  checkbox: checkable('indicator'),
  radio: checkable('indicator'),
  radioGroup: GROUP,
  toggleGroup: GROUP,
  slider: {
    values: [takes('value', 'number'), DISABLED],
    parts: [needsPart('track'), takesPart('range'), needsPart('thumb')]
  },
  progress: {
    values: [takes('value', 'number')],
    parts: [needsPart('track'), needsPart('indicator')]
  },
  tabs: {
    values: [takes('value', 'choice')],
    parts: [
      needsPart('list', { children: 'trigger' }),
      takesPart('panels', { children: 'content' })
    ]
  },
  collapsible: {
    values: [takes('open', 'boolean'), DISABLED],
    parts: [needsPart('trigger'), needsPart('content')]
  },
  accordion: GROUP
} satisfies Record<string, BehaviourContract>

export type BehaviourKind = keyof typeof CONTROLS

export const BEHAVIOUR_KINDS = Object.keys(CONTROLS) as BehaviourKind[]

export const BEHAVIOUR_CONTRACTS: Readonly<Record<BehaviourKind, BehaviourContract>> = CONTROLS

export function behaviourContract(kind: BehaviourKind): BehaviourContract {
  return BEHAVIOUR_CONTRACTS[kind]
}
