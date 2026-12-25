import { drawnOn, type ControlModel } from '#dom-css/behaviours/controls'
import type { ControlRole, ControlRoles } from '#dom-css/behaviours/roles'
import { allElements } from '#dom-css/behaviours/states/tree'
import type { StateElement } from '#dom-css/behaviours/states/types'
import { omit } from 'es-toolkit/object'

import type { BehaviourKind } from '@kalka/scene-graph'

import { activeTriggers } from '../components/repeats'
import type { LayerRole } from '../components/types'
import { isDisabled, onValue, stateNames } from './drawings'
import { describeProgress, followValue, makeInput, runSlider } from './inputs'
import { pathOf } from './trees'

type Attributes = Record<string, string>

/** Where the script finds what to run: the kind of a control, and the job of a part of it. */
const CONTROL_ATTR = 'data-control'
const PART_ATTR = 'data-part'

/** Tags a layer is drawn with that a button can take the place of. */
const PLAIN_TAGS = new Set(['div', 'span', 'p', 'section', 'article', 'header', 'li', 'label'])
const INTERACTIVE_TAGS = new Set(['a', 'button', 'input', 'textarea', 'select', 'label'])

export interface WireContext {
  control: ControlModel
  roles: ControlRoles
  /** Whether a layer, by its path, is a control or a link of its own. */
  isTaken: (path: string) => boolean
}

const set = (element: StateElement, attrs: Attributes) => Object.assign(element.attrs, attrs)

/**
 * Makes a button of a layer. One that holds something to click itself cannot be a button in HTML,
 * so it only says that it is one, and the script has it answer the keyboard.
 */
function makeButton(element: StateElement, isTaken: WireContext['isTaken']): void {
  element.base = { cursor: 'pointer', ...element.base }
  const [, ...inside] = allElements(element)
  const holdsControl = inside.some(
    (layer) => INTERACTIVE_TAGS.has(layer.tagName) || isTaken(pathOf(layer))
  )
  if (!holdsControl && PLAIN_TAGS.has(element.tagName)) {
    element.tagName = 'button'
    element.attrs = { type: 'button', ...element.attrs }
  } else if (!INTERACTIVE_TAGS.has(element.tagName)) set(element, { role: 'button', tabindex: '0' })
}

const PRESSABLE: ReadonlySet<BehaviourKind> = new Set([
  'button',
  'switch',
  'checkbox',
  'radio',
  'toggle'
])
const CHECKED_ROLES: Partial<Record<BehaviourKind, string>> = {
  switch: 'switch',
  checkbox: 'checkbox',
  radio: 'radio'
}
const GROUP_ROLES: Partial<Record<BehaviourKind, string>> = {
  radioGroup: 'radiogroup',
  toggleGroup: 'group'
}

/** Whether a collapsible starts open, or whatever else is on or off starts on. */
function startsOn(control: ControlModel): boolean {
  const value = onValue(control)
  return value !== undefined && drawnOn(control, value) === true
}

const wordsIn = (element: StateElement): boolean =>
  element.children.some((child) => (child.type === 'text' ? /\S/.test(child.text) : wordsIn(child)))

function wireRoot(root: StateElement, { control, isTaken }: WireContext): void {
  const { kind } = control
  if (PRESSABLE.has(kind)) makeButton(root, isTaken)
  // A button does nothing by itself, so the script need not know of it.
  if (kind !== 'button') set(root, { [CONTROL_ATTR]: kind })
  const role = CHECKED_ROLES[kind] ?? GROUP_ROLES[kind]
  if (role) set(root, { role })
  const isOn = startsOn(control)
  if (CHECKED_ROLES[kind]) set(root, { 'aria-checked': String(isOn) })
  if (kind === 'toggle') set(root, { 'aria-pressed': String(isOn) })
  if (CHECKED_ROLES[kind] || kind === 'toggle' || kind === 'collapsible')
    set(root, { 'data-state': stateNames(control)[isOn ? 0 : 1] })
  if (PRESSABLE.has(kind) && !wordsIn(root) && !root.attrs['aria-label'])
    set(root, { 'aria-label': root.name })
  if (!isDisabled(control)) return
  set(root, { 'data-disabled': '' })
  if (root.tagName === 'button') set(root, { disabled: '' })
  root.base = omit(root.base, ['cursor'])
}

function wirePart(element: StateElement, part: string, context: WireContext): void {
  const { control, isTaken } = context
  const isOpen = startsOn(control)
  switch (`${control.kind} ${part}`) {
    case 'collapsible trigger':
      makeButton(element, isTaken)
      set(element, { [PART_ATTR]: 'trigger', 'aria-expanded': String(isOpen) })
      if (isDisabled(control) && element.tagName === 'button') set(element, { disabled: '' })
      return
    case 'collapsible content':
      set(element, { [PART_ATTR]: 'content' })
      if (!isOpen) set(element, { hidden: '' })
      return
    case 'tabs list':
      set(element, { role: 'tablist' })
      return
    case 'numberField increment':
    case 'numberField decrement':
      makeButton(element, isTaken)
      set(element, { [PART_ATTR]: part, 'aria-label': element.name })
      return
    case 'slider range':
    case 'slider thumb':
    case 'progress indicator':
      followValue(element, part, control)
  }
}

function wireRole(element: StateElement, role: ControlRole, context: WireContext): void {
  switch (role.type) {
    case 'part':
      wirePart(element, role.part, context)
      return
    case 'trigger': {
      const isActive = role.index === 0
      makeButton(element, context.isTaken)
      set(element, {
        role: 'tab',
        [PART_ATTR]: 'trigger',
        'aria-selected': String(isActive),
        'data-state': isActive ? 'active' : 'inactive',
        tabindex: isActive ? '0' : '-1'
      })
      return
    }
    case 'panel':
      set(element, { role: 'tabpanel', [PART_ATTR]: 'content' })
      if (role.index > 0) set(element, { hidden: '' })
      return
    case 'text':
      if (['textField', 'textarea', 'numberField'].includes(context.control.kind))
        makeInput(element, context.control, role.valueId)
  }
}

/** Makes what a control is in HTML of the layers that draw it, for a script to run. */
export function wireControl(root: StateElement, context: WireContext): void {
  const { control, roles } = context
  const layers = new Map<string, StateElement>()
  for (const element of allElements(root))
    if (!layers.has(pathOf(element))) layers.set(pathOf(element), element)
  const triggers = control.triggers.flatMap((path) => layers.get(path) ?? [])
  if (triggers.length > 0)
    activeTriggers(
      new Map(triggers.map((layer): [StateElement, LayerRole] => [layer, { part: 'trigger' }]))
    )

  wireRoot(root, context)
  for (const [path, element] of layers) {
    const role = element === root ? undefined : roles.at(path)
    if (role?.control === control) wireRole(element, role, context)
  }
  if (control.kind === 'slider') runSlider(root, control)
  if (control.kind === 'progress') describeProgress(root, control)
}
