import type { BehaviourArgs } from '#dom-css/behaviours/args'
import type { StateStyles } from '#dom-css/behaviours/states/types'

import type { GeneratedKind } from './kinds'

/** What every prop made from a property of the design has. */
interface FromProperty {
  /** The prop's identifier. */
  name: string
  /** The property's name in the document. */
  property: string
}

/** Picks a variant. The root says which in a `data-*` attribute the state styles go by. */
export interface VariantProp extends FromProperty {
  type: 'variant'
  options: string[]
  default: string
}

/** The words of the text layers bound to the property. */
export interface TextProp extends FromProperty {
  type: 'text'
  /** The property's id, by which instances give it a value. */
  id: string
  default: string
}

/** Whether the layers bound to the property are there. */
export interface BooleanProp extends FromProperty {
  type: 'boolean'
  id: string
  default: boolean
}

/** Content for a frame, which shows the design's own when it gets none. */
export interface SlotProp extends FromProperty {
  type: 'slot'
  id: string
}

export type ComponentProp = VariantProp | TextProp | BooleanProp | SlotProp

/** The props of one type, in order. */
export const propsOf = <Type extends ComponentProp['type']>(
  { props }: ComponentModel,
  type: Type
): Extract<ComponentProp, { type: Type }>[] =>
  props.filter((prop): prop is Extract<ComponentProp, { type: Type }> => prop.type === type)

export interface Range {
  min: number
  max: number
  step: number
}

/** One of several strings, such as the tab that is open; null for a group with none chosen. */
export interface Choice {
  options: string[]
  default: string | null
}

/** A field's words. An empty one may show others in their place, when the design draws that. */
export interface FieldText {
  default: string
  placeholder: string | null
}

/**
 * The value people change by using the control, which the component passes both ways. `name` is
 * its prop: `value`, or for one that is on or off what Reka and Radix call it, such as `checked`.
 */
export type ControlValue = { name: string } & (
  | { type: 'flag' }
  | ({ type: 'choice' } & Choice)
  | ({ type: 'number'; default: number } & Range)
  | ({ type: 'text' } & FieldText)
)

/** A value of a certain type, or undefined when the control holds another or none. */
export const valueOf = <Type extends ControlValue['type']>(
  { value }: ComponentModel,
  type: Type
): Extract<ControlValue, { type: Type }> | undefined =>
  value?.type === type ? (value as Extract<ControlValue, { type: Type }>) : undefined

/** Another generated component standing where the design has an instance of it. */
export interface ComponentUse {
  type: 'component'
  /** Its identifier, which is its file's name too. */
  component: string
  /** The values the instance shows, other than the defaults. */
  props: { name: string; value: string | boolean }[]
  /** The prop of its two-way value, when the instance has it on. */
  on: string | null
}

/** An icon of a set, which Iconify's component draws. */
export interface IconUse {
  type: 'icon'
  /** `prefix:name`. */
  icon: string
}

/** What stands in for a layer of the design. */
export type LayerUse = ComponentUse | IconUse

/** What a layer is in the generated component, beyond what it looks like. */
export interface LayerRole {
  /** The behaviour part it draws; `root` for the control itself. */
  part?: string
  /** For a part there is one of per value, such as a tab's trigger, the value it is for. */
  value?: string
  /** What it uses in place of its own layers. */
  use?: LayerUse
  /** The text prop it shows. */
  text?: string
  /** The boolean prop that shows it. */
  shownBy?: string
  /** The slot prop whose content it holds. */
  slot?: string
  /** It is the input of a field, or is left out because the input takes its place. */
  input?: 'drawn' | 'replaced'
}

/** An element of the generated markup, before a framework says what draws it. */
export interface ComponentElement extends Pick<LayerRole, 'value' | 'shownBy' | 'slot'> {
  type: 'element'
  part: string | null
  /** What the design draws it as, for a part no primitive has a component for. */
  tag: string
  /** The class the state styles know it by. */
  className: string
  /** What the design sets, such as an image's `src` or classes of the document's own. */
  attrs: Record<string, string>
  children: ComponentNode[]
}

export type ComponentNode =
  | ComponentElement
  | { type: 'text'; value: string }
  | { type: 'textProp'; name: string }
  | { type: 'input'; className: string }
  | (LayerUse & { className: string })

/** A component as every framework generates it: what it takes, what it draws, and its look. */
export interface ComponentModel {
  /** Its identifier, which is its file's name too. */
  name: string
  kind: GeneratedKind
  tree: ComponentElement
  styles: StateStyles
  value: ControlValue | null
  /** In props order: variants, texts, booleans, slots. */
  props: ComponentProp[]
  /** Whether it can be disabled, which it can when the design draws how that looks. */
  disabled: boolean
  /** Whether it is an item, which takes the `value` its group knows it by. */
  isItem: boolean
  /** The component of its items, for a group. */
  item: ComponentModel | null
  /** Which variant properties draw its values and states, which instances of it are read by. */
  args: BehaviourArgs
}

/** The files a framework writes for a component, and what its stories have to know. */
export interface GeneratedComponent {
  files: { path: string; content: string }[]
  /** Where stories import it from, and whether by name or as the default export. */
  entry: { path: string; named: boolean }
  /** The prop that sets its value from a story, if it has one. */
  valueArg: string | null
  /** Whether that prop takes a list with the value in it, as Radix's slider does. */
  valueList?: boolean
}

export type ComponentGenerator = (component: ComponentModel) => Promise<GeneratedComponent>
