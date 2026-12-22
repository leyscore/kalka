import { reactive } from 'vue'

import type { InstanceState } from '@kalka/core/editor'
import { booleanOf, type ControlModel } from '@kalka/dom-css/export'
import { numberSettings, type BehaviourKind, type InteractionState } from '@kalka/scene-graph'

type Controls = ReadonlyMap<string, ControlModel>

/** What one control of an island holds while it runs. */
export interface ControlState {
  booleans: Partial<Record<string, boolean>>
  texts: Partial<Record<string, string>>
  number: number
  /** The chosen tab, radio, toggle, or accordion item, as its index; '' when none is. */
  choice: string
  hovered: boolean
  pressed: boolean
  /** Whether the control shows focus: from the keyboard, or always for a text field. */
  focused: boolean
}

/** The fields whose Filled value follows whether they hold text. */
const FIELDS: ReadonlySet<BehaviourKind> = new Set(['textField', 'textarea', 'numberField'])

/** The item drawn on. Tabs and radios always have one on; other groups may have none. */
function drawnChoice({ kind, items }: ControlModel): string {
  if (kind === 'tabs') return '0'
  const drawn = items.findIndex(
    (item) => (booleanOf(item, 'value') ?? booleanOf(item, 'open'))?.designed
  )
  if (drawn !== -1) return String(drawn)
  return kind === 'radioGroup' ? '0' : ''
}

/** A control as its instance is drawn; a field drawn empty shows its text as the placeholder. */
function startState(control: ControlModel): ControlState {
  const isEmpty = booleanOf(control, 'filled')?.designed === false
  const booleans: ControlState['booleans'] = {}
  for (const id of Object.keys(control.booleans)) booleans[id] = control.booleans[id].designed
  const texts: ControlState['texts'] = {}
  for (const id of Object.keys(control.texts)) texts[id] = isEmpty ? '' : control.texts[id].designed
  return {
    booleans,
    texts,
    number: numberSettings(control.behaviour, 'value')?.default ?? 0,
    choice: drawnChoice(control),
    hovered: false,
    pressed: false,
    focused: false
  }
}

/** The island's controls as they start, by layer path. */
export function createIslandState(controls: Controls) {
  const state = new Map<string, ControlState>()
  for (const control of controls.values()) state.set(control.path, startState(control))
  return reactive(state)
}

export type IslandState = ReturnType<typeof createIslandState>

/** Whether a control is disabled: its disabled value is on, or it is drawn disabled. */
export function isDisabled(control: ControlModel, state: ControlState): boolean {
  return state.booleans.disabled === true || control.states?.designedDisabled === true
}

function shownAs(control: ControlModel, state: ControlState): InteractionState {
  if (isDisabled(control, state)) return 'disabled'
  if (state.pressed) return 'pressed'
  if (state.hovered) return 'hover'
  return state.focused ? 'focus' : 'rest'
}

/** The variants and properties that draw a control as it is now. */
function drawnAs(control: ControlModel, state: ControlState): InstanceState {
  const drawn = {
    variants: {} as Record<string, string>,
    prefer: {} as Record<string, string>,
    properties: {} as Record<string, string>,
    reveal: control.reveal
  }
  const isField = FIELDS.has(control.kind)
  for (const id of Object.keys(control.booleans)) {
    const { definition, on, off } = control.booleans[id]
    const isOn = id === 'filled' && isField ? Boolean(state.texts.value) : state.booleans[id]
    if (isOn === undefined) continue
    const variant = isOn ? on : off
    if (definition.type === 'BOOLEAN') drawn.properties[definition.id] = String(isOn)
    else if (variant) drawn.variants[definition.name] = variant
  }
  if (control.states) {
    const { name, values } = control.states
    const value = values[shownAs(control, state)] ?? control.states.rest
    if (value) drawn.prefer[name] = value
  }
  return drawn
}

/** How each instance of the island is shown, by layer path, for `resolvePlayState`. */
export function instanceStates(controls: Controls, state: IslandState): Map<string, InstanceState> {
  const shown = new Map<string, InstanceState>()
  for (const control of controls.values()) {
    const current = state.get(control.path)
    if (current) shown.set(control.path, drawnAs(control, current))
  }
  return shown
}
