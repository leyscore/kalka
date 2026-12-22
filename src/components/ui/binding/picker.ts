import type { Color } from '@kalka/scene-graph/primitives'
import type { BindingState } from '@kalka/vue'

import type { PickerWording } from '@/components/ui/select/options'

import type { BindingFieldUI, BindingLook } from './ui'

/** A variable as the picker lists it. */
export interface VariablePickerItem {
  id: string
  name: string
  /** A color variable shows a swatch of its value instead of the variable icon. */
  color?: Color
  /** The list is grouped by collection. */
  collection?: string
}

/** The form under the list that makes a variable from the value. No `createLabel`, no form. */
interface CreateWording {
  createLabel?: string
  createSubmitLabel?: string
  createNamePlaceholder?: string
  /** The name offered, selected, when creating starts. */
  createDefaultName?: string
}

export interface VariablePickerProps
  extends PickerWording, CreateWording, Omit<BindingLook, 'open' | 'state'> {
  state: BindingState
  /** The variable the value is bound to now; it carries the check. */
  selected?: string
  items: VariablePickerItem[]
  /** Names the trigger and titles the open list. */
  triggerLabel: string
  /** Under the list once bound: keeps the value and drops the variable. */
  detachLabel: string
  side?: 'left' | 'right' | 'top' | 'bottom'
  ui?: BindingFieldUI
}
