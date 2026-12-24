import type { Behaviour } from '@kalka/scene-graph'

/** How a kind of component is generated, as far as every framework has it the same. */
export interface KindSpec {
  /**
   * The primitive that Reka UI and Radix UI both call by this name. A kind without one, or a
   * part not among `parts`, is made of the design's own elements.
   */
  primitive?: string
  /** The parts beside the root that the primitive has a component for. */
  parts?: readonly string[]
  /** What the primitive calls its root, when that is not `Root`. */
  root?: 'Item'
  /** Radix has no such primitive, so in React these are native inputs. */
  rekaOnly?: true
  /** Parts drawn by a native button, whose own look is cleared for the design's. */
  buttons?: readonly string[]
  /** The kind of a group's items, which have a component of their own. */
  items?: GeneratedKind
  /** The text value whose layer is drawn as an input, and the element of that input. */
  input?: { value: string; tag: 'input' | 'textarea' }
  /** Its value is a number between two bounds. */
  ranged?: true
  /** What the primitive sets on a part to place it, so that the drawn place has to go. */
  placed?: Record<string, readonly string[]>
}

const KINDS = {
  button: { buttons: ['root'] },
  switch: { primitive: 'Switch', parts: ['thumb'], buttons: ['root'] },
  checkbox: { primitive: 'Checkbox', parts: ['indicator'], buttons: ['root'] },
  toggle: { primitive: 'Toggle', buttons: ['root'] },
  collapsible: { primitive: 'Collapsible', parts: ['trigger', 'content'], buttons: ['trigger'] },
  tabs: { primitive: 'Tabs', parts: ['list', 'trigger', 'content'], buttons: ['trigger'] },
  radioGroup: { primitive: 'RadioGroup', items: 'radioGroupItem' },
  toggleGroup: { primitive: 'ToggleGroup', items: 'toggleGroupItem' },
  accordion: { primitive: 'Accordion', items: 'accordionItem' },
  slider: {
    primitive: 'Slider',
    parts: ['track', 'range', 'thumb'],
    ranged: true,
    placed: { range: ['left', 'right', 'width'], thumb: ['left', 'right', 'transform'] }
  },
  progress: {
    primitive: 'Progress',
    parts: ['indicator'],
    ranged: true,
    placed: { indicator: ['width'] }
  },
  numberField: {
    primitive: 'NumberField',
    parts: ['increment', 'decrement'],
    rekaOnly: true,
    buttons: ['increment', 'decrement'],
    input: { value: 'text', tag: 'input' },
    ranged: true
  },
  textField: { input: { value: 'value', tag: 'input' } },
  textarea: { input: { value: 'value', tag: 'textarea' } },
  radioGroupItem: {
    primitive: 'RadioGroup',
    root: 'Item',
    parts: ['indicator'],
    buttons: ['root']
  },
  toggleGroupItem: { primitive: 'ToggleGroup', root: 'Item', buttons: ['root'] },
  accordionItem: {
    primitive: 'Accordion',
    root: 'Item',
    parts: ['trigger', 'content'],
    buttons: ['trigger']
  },
  /** A component without a behaviour: its properties are its props, and it controls nothing. */
  plain: {}
} as const

/** What a component can be generated as: a control, an item of a group, or `plain`. */
export type GeneratedKind = keyof typeof KINDS

export const kindSpec = (kind: GeneratedKind): KindSpec => KINDS[kind]

/** What a behaviour's component is generated as, or null for a kind that has no generator yet. */
export const kindOf = ({ kind }: Behaviour): GeneratedKind | null =>
  Object.hasOwn(KINDS, kind) ? (kind as GeneratedKind) : null

/** What the primitive calls the component that draws a part, if it has one: `Root`, `Thumb`. */
export function primitivePart(kind: GeneratedKind, part: string | null): string | null {
  const { primitive, root = 'Root', parts = [] } = kindSpec(kind)
  if (!primitive || part === null) return null
  if (part === 'root') return root
  return parts.includes(part) ? part.charAt(0).toUpperCase() + part.slice(1) : null
}
