import { tv } from 'tailwind-variants'

import type { BindingState } from '@kalka/vue'

import { slotClasses, type ThemeUI } from '@/components/ui/styles'
import theme, { type BindingFieldTheme } from '@/theme/binding/field'

/** The theme with its state still open, for the parts that follow a field's binding. */
export const bindingField = tv(theme)

export type BindingFieldUI = ThemeUI<BindingFieldTheme>

/** What a bound field looks like depends on: its binding, an open picker, a derived value. */
export interface BindingFieldState {
  state?: BindingState
  open?: boolean
  disabled?: boolean
  /** The value comes from elsewhere, such as an instance's main component. */
  derived?: boolean
}

/** Every part of an unbound field, for a field that lays one out itself. */
export function useBindingFieldUI() {
  return slotClasses(bindingField())
}
