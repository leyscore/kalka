import type { ControlModel } from '@kalka/dom-css/export'
import type { InteractionState } from '@kalka/scene-graph'

import type { InstanceState } from './states'

/** The variants and properties that draw a control with these values, looking as `shown`. */
export function controlState(
  control: ControlModel,
  values: Partial<Record<string, boolean>>,
  shown: InteractionState
): InstanceState {
  const variants: Record<string, string> = {}
  const prefer: Record<string, string> = {}
  const properties: Record<string, string> = {}
  for (const id of Object.keys(control.booleans)) {
    const { property, binding } = control.booleans[id]
    const isOn = values[id]
    if (isOn === undefined) continue
    const variant = isOn ? binding.on : binding.off
    if (property.type === 'BOOLEAN') properties[property.id] = String(isOn)
    else if (variant) variants[property.name] = variant
  }
  if (control.states) {
    const { name, values: looks, rest } = control.states
    const value = looks[shown] ?? rest
    if (value) prefer[name] = value
  }
  return { variants, prefer, properties, reveal: control.reveal }
}
