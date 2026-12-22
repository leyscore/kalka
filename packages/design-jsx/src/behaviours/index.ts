import type { BehaviourKind } from '@kalka/scene-graph'

/** What writing a Reka UI element does to the component being built. */
export type RekaRole =
  /** Its root: a main component that behaves as this control. */
  | { behavesAs: BehaviourKind }
  /** The slot for one of its parts, as `thumb` in a switch. */
  | { slot: string }
  /** One of several like it in a slot, such as a trigger in a tab list. */
  | { inside: string }
  /** The text layer that shows a value, through a text property of the component. */
  | { shows: string }
  /** A wrapper Reka needs and a drawing does not: a plain frame. */
  | { wrapper: true }

/**
 * Reka UI's anatomy: its namespaces, their parts, and what each part is here. An `Item` with a
 * behaviour is the component of a group's items when written on its own; inside the group, with
 * `of`, it is an instance of that component.
 */
export const REKA_PARTS = {
  Button: { Root: { behavesAs: 'button' } },
  Toggle: { Root: { behavesAs: 'toggle' } },
  Switch: { Root: { behavesAs: 'switch' }, Thumb: { slot: 'thumb' } },
  Checkbox: { Root: { behavesAs: 'checkbox' }, Indicator: { slot: 'indicator' } },
  RadioGroup: {
    Root: { behavesAs: 'radioGroup' },
    Item: { behavesAs: 'radio' },
    Indicator: { slot: 'indicator' }
  },
  ToggleGroup: { Root: { behavesAs: 'toggleGroup' }, Item: { behavesAs: 'toggle' } },
  Slider: {
    Root: { behavesAs: 'slider' },
    Track: { slot: 'track' },
    Range: { slot: 'range' },
    Thumb: { slot: 'thumb' }
  },
  Progress: {
    Root: { behavesAs: 'progress' },
    Track: { slot: 'track' },
    Indicator: { slot: 'indicator' }
  },
  Tabs: {
    Root: { behavesAs: 'tabs' },
    List: { slot: 'list' },
    Trigger: { inside: 'list' },
    Content: { inside: 'panels' }
  },
  Collapsible: {
    Root: { behavesAs: 'collapsible' },
    Trigger: { slot: 'trigger' },
    Content: { slot: 'content' }
  },
  Accordion: {
    Root: { behavesAs: 'accordion' },
    Item: { behavesAs: 'collapsible' },
    Header: { wrapper: true },
    Trigger: { slot: 'trigger' },
    Content: { slot: 'content' }
  },
  NumberField: {
    Root: { behavesAs: 'numberField' },
    Input: { shows: 'text' },
    Increment: { slot: 'increment' },
    Decrement: { slot: 'decrement' }
  },
  TextField: { Root: { behavesAs: 'textField' }, Input: { shows: 'value' } },
  Textarea: { Root: { behavesAs: 'textarea' }, Input: { shows: 'value' } }
} as const satisfies Record<string, Record<string, RekaRole>>

/** The namespaces with their parts, for typing the elements made from them. */
export type RekaNamespaces = typeof REKA_PARTS

type RekaCatalogue = Readonly<Partial<Record<string, Readonly<Partial<Record<string, RekaRole>>>>>>

/** The same catalogue for looking up names that come from JSX. */
export const REKA_ELEMENTS: RekaCatalogue = REKA_PARTS

/** The role of an element type such as `Switch.Thumb`; undefined for elements that are not Reka's. */
export function rekaRole(type: string): RekaRole | undefined {
  const dot = type.indexOf('.')
  return dot === -1 ? undefined : REKA_ELEMENTS[type.slice(0, dot)]?.[type.slice(dot + 1)]
}

/** The part name in an element type: `Thumb` in `Switch.Thumb`. */
export function rekaPartName(type: string): string {
  return type.slice(type.indexOf('.') + 1)
}

/** A value kept in a component property: its name, or with the variant values for on and off. */
export type BindingProp = string | { property: string; on?: string; off?: string }

/** Whether an element's props say which existing component it is an instance of. */
export function namesComponent({ of, component, componentId }: Record<string, unknown>): boolean {
  return [of, component, componentId].some((reference) => reference !== undefined)
}
