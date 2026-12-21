import { tv } from 'tailwind-variants'

import type { BindingState } from '@kalka/vue'

import { slotClasses, type ThemeUI } from '@/components/ui/styles'
import theme, { type BindingFieldTheme } from '@/theme/binding/field'

const bindingField = tv(theme)

export type BindingFieldUI = ThemeUI<BindingFieldTheme>

/** How a field bound to a variable looks: its binding, an open picker, a derived value. */
export interface BindingFieldUIOptions {
  state?: BindingState
  open?: boolean
  disabled?: boolean
  derived?: boolean
}

/** The parts of a bound field (pill, trigger, create form) in the given state. */
export function useBindingFieldUI(options: BindingFieldUIOptions = {}, ui?: BindingFieldUI) {
  return slotClasses(bindingField(options), ui)
}
