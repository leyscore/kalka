import type { Color } from '@kalka/scene-graph/primitives'
import type { BindingState } from '@kalka/vue'

import type { PickerWording } from '@/components/ui/select/options'

import type { BindingFieldState, BindingFieldUI } from './ui'

/** A variable as the picker lists it. */
export interface VariablePickerItem {
  id: string
  name: string
  /** The list is grouped by collection. */
  collection?: string
  /** A color variable shows a swatch of its value instead of the variable icon. */
  color?: Color
}

/** The wording of "create a variable from this value", under the list. */
export interface NewVariableText {
  createNamePlaceholder?: string
  createSubmitLabel?: string
  /** The name offered, selected, when creating starts. */
  createDefaultName?: string
}

export interface VariablePickerProps
  extends NewVariableText, PickerWording, Pick<BindingFieldState, 'disabled' | 'derived'> {
  items: VariablePickerItem[]
  /** The variable the value is bound to now; it carries the check. */
  selected?: string
  state: BindingState
  /** Names the trigger and titles the open list. */
  triggerLabel: string
  /** Under the list once bound: keeps the value and drops the variable. */
  detachLabel: string
  /** Under the list: creates a variable from the value. Left out, there is no such action. */
  createLabel?: string
  side?: 'left' | 'right' | 'top' | 'bottom'
  ui?: BindingFieldUI
}
