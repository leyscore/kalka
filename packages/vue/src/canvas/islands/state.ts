import { computed, reactive, shallowRef, watch } from 'vue'

import type { Editor, InstanceState } from '@kalka/core/editor'
import {
  behaviourControls,
  booleanOf,
  controlRoles,
  type ControlModel
} from '@kalka/dom-css/export'
import { numberSettings, type BehaviourKind, type InteractionState } from '@kalka/scene-graph'

type Controls = ReadonlyMap<string, ControlModel>

/** The values a person can change in one running control. */
export interface ControlState extends Touched {
  booleans: Partial<Record<string, boolean>>
  texts: Partial<Record<string, string>>
  number: number
  /** Index of the option picked in a group, as text. Empty until one is picked. */
  choice: string
}

/**
 * Whether the pointer is over a control, whether it is held down, and whether it shows focus: from
 * the keyboard, or always for a text field.
 */
type Touched = Record<'hovered' | 'pressed' | 'focused', boolean>

/** How a control starts: the person has not come near it. */
const UNTOUCHED: Touched = { hovered: false, pressed: false, focused: false }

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
    ...UNTOUCHED
  }
}

/** Gives every control its designed values, keyed by the path of its layer. */
export function createIslandState(controls: Controls) {
  const state = new Map<string, ControlState>()
  for (const control of controls.values()) state.set(control.path, startState(control))
  return reactive(state)
}

export type IslandState = ReturnType<typeof createIslandState>

/**
 * The controls of a layer that runs on its own, what each layer in it is to them, and how the
 * person left them. An edit of the design that leaves the same controls keeps them as they were
 * set; another layer, or another `revision`, starts them again as designed.
 */
export function useRunningControls(editor: Editor, rootId: () => string, revision: () => number) {
  const design = computed(() => {
    void editor.state.sceneVersion
    const controls = behaviourControls(editor.graph, rootId())
    return { controls, roles: controlRoles(controls), paths: [...controls.keys()].join('\n') }
  })
  const running = shallowRef(createIslandState(design.value.controls))
  watch([rootId, revision, () => design.value.paths], () => {
    running.value = createIslandState(design.value.controls)
  })
  return {
    running,
    roles: computed(() => design.value.roles),
    /** How each instance is shown now. */
    instances: computed(() => instanceStates(design.value.controls, running.value))
  }
}

/** True when its `disabled` property is set, or when the designer drew it in that state. */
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

/**
 * Translates control values into the variants and texts `resolvePlayState` applies, keyed by path.
 */
export function instanceStates(controls: Controls, state: IslandState): Map<string, InstanceState> {
  const shown = new Map<string, InstanceState>()
  for (const control of controls.values()) {
    const current = state.get(control.path)
    if (current) shown.set(control.path, drawnAs(control, current))
  }
  return shown
}
