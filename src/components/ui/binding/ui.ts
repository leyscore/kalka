import { tv } from 'tailwind-variants'

import type { BindingState } from '@kalka/vue'

import { slotClasses, type ThemeUI } from '@/components/ui/styles'
import theme, { type BindingFieldTheme } from '@/theme/binding/field'

const bindingField = tv(theme)

export type BindingFieldUI = ThemeUI<BindingFieldTheme>

/** What shows on a field about its binding, on the pill and the diamond alike. */
export interface BindingLook {
  state?: BindingState
  /** The value comes from elsewhere, such as an instance's main component. */
  derived?: boolean
  disabled?: boolean
  /** The variable picker is open. */
  open?: boolean
}

/** The classes of a bound field's parts: its pill, its diamond, the form that creates a variable. */
export function useBindingFieldUI(look: BindingLook = {}, ui?: BindingFieldUI) {
  return slotClasses(bindingField(look), ui)
}

/** The same look as attributes, present when true, for owners' styles and for tests. */
export function bindingData({ derived, disabled, open }: BindingLook) {
  const present = (on?: boolean) => (on ? '' : undefined)
  return {
    'data-open': present(open),
    'data-derived': present(derived),
    'data-disabled': present(disabled)
  }
}
