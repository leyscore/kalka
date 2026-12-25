import type { ControlModel } from '#dom-css/behaviours/controls'
import type { ControlRoles } from '#dom-css/behaviours/roles'
import { FOCUSED_INSIDE } from '#dom-css/behaviours/states/conditions'
import type { StateCondition } from '#dom-css/behaviours/states/types'
import type { DesignElement } from '#dom-css/types'

import type { SceneGraph } from '@kalka/scene-graph'

/** What the pointer or the keyboard does to a control, the ones that win over others last. */
export const TOUCHES = ['focus', 'hover', 'pressed'] as const
export type Touch = (typeof TOUCHES)[number]

/** How the controls at one depth are drawn: those around them are on, those inside at rest. */
export interface DrawnState {
  /** How many other controls are around the ones it is about. */
  depth: number
  isOn: boolean
  touch: Touch | null
}

/** An artboard as it is drawn with its controls in a state. */
export interface StateDrawing extends DrawnState {
  /** The document in that state, whose variants have layers of their own. */
  graph: SceneGraph
  root: DesignElement
}

/** One size of a screen, in every state that its controls can be in. */
export interface ArtboardDrawings {
  rootId: string
  width: number
  /** The controls in it, by path, and what each layer is to them. */
  controls: ReadonlyMap<string, ControlModel>
  roles: ControlRoles
  states: readonly StateDrawing[]
}

/** The value that says whether a control is on, for a kind that is on or off. */
export const onValue = ({ kind, booleans }: ControlModel): string | undefined => {
  if (kind === 'collapsible') return 'open'
  return ['value', 'filled'].find((id) => Object.hasOwn(booleans, id))
}

/** The names that Reka UI has for on and off, which the rules of states and the script go by. */
export function stateNames({ kind }: ControlModel): [on: string, off: string] {
  if (kind === 'toggle') return ['on', 'off']
  return kind === 'collapsible' ? ['open', 'closed'] : ['checked', 'unchecked']
}

/** What is true of a control while a state shows. */
export function conditionsOf(control: ControlModel, { isOn, touch }: DrawnState): StateCondition[] {
  const conditions: StateCondition[] = []
  if (isOn)
    conditions.push(
      onValue(control) === 'filled'
        ? { type: 'filled' }
        : { type: 'state', value: stateNames(control)[0] }
    )
  if (touch) {
    const within = touch === 'focus' && FOCUSED_INSIDE.has(control.kind)
    conditions.push({ type: 'interaction', state: touch, ...(within ? { within } : {}) })
  }
  return conditions
}

/** Whether visitors can bring a control into a state, and the design draws it there. */
export function canBe(control: ControlModel, { isOn, touch }: DrawnState): boolean {
  if (isOn && onValue(control) === undefined) return false
  if (!touch) return true
  return control.states?.values[touch] !== undefined && !isDisabled(control)
}

export const isDisabled = ({ designed, states }: ControlModel): boolean =>
  designed.disabled || states?.designedDisabled === true

/** The controls around each one, outermost first. */
export function controlsAround(
  controls: ReadonlyMap<string, ControlModel>
): Map<ControlModel, ControlModel[]> {
  const around = new Map<ControlModel, ControlModel[]>()
  for (const control of controls.values()) {
    const steps = control.path.split('/')
    const outer = steps.flatMap((_, at) => controls.get(steps.slice(0, at).join('/')) ?? [])
    around.set(control, outer)
  }
  return around
}
