import { mapValues } from 'es-toolkit/object'

import { elementFunction } from '../components'
import type { BaseProps, TreeChild, TreeNode } from '../tree'
import { REKA_PARTS, type BindingProp, type RekaNamespaces } from './index'

type ValueBindings = Partial<Record<'modelValue' | 'open' | 'disabled' | 'filled', BindingProp>>
type NumberRange = Partial<Record<'min' | 'max' | 'step' | 'defaultValue', number>>

/** What a frame takes, with what a root says about its behaviour. */
export interface RekaProps extends BaseProps, ValueBindings, NumberRange {
  /** The property whose variants show the control hovered, pressed, focused or disabled. */
  states?: string
  /** In a group's root: the component or component set this item is an instance of. */
  of?: string
}

export type RekaElement = (props?: RekaProps, ...children: TreeChild[]) => TreeNode

function rekaElement(type: string): RekaElement {
  const element = elementFunction<RekaProps>(type)
  return (props = {}, ...children) => element(props, ...children)
}

/** The parts of a namespace as functions, so TSX can write `<Switch.Thumb />`. */
function partsOf<Name extends keyof RekaNamespaces>(
  name: Name
): Record<keyof RekaNamespaces[Name], RekaElement> {
  return mapValues(REKA_PARTS[name], (_, part) => rekaElement(`${name}.${String(part)}`))
}

export const Accordion = partsOf('Accordion')
export const Button = partsOf('Button')
export const Checkbox = partsOf('Checkbox')
export const Collapsible = partsOf('Collapsible')
export const NumberField = partsOf('NumberField')
export const Progress = partsOf('Progress')
export const RadioGroup = partsOf('RadioGroup')
export const Slider = partsOf('Slider')
export const Switch = partsOf('Switch')
export const Tabs = partsOf('Tabs')
export const TextField = partsOf('TextField')
export const Textarea = partsOf('Textarea')
export const Toggle = partsOf('Toggle')
export const ToggleGroup = partsOf('ToggleGroup')
