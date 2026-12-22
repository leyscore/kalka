import {
  AccordionContent,
  AccordionHeader,
  AccordionItem,
  AccordionRoot,
  AccordionTrigger,
  CheckboxRoot,
  CollapsibleContent,
  CollapsibleRoot,
  CollapsibleTrigger,
  NumberFieldDecrement,
  NumberFieldIncrement,
  NumberFieldInput,
  NumberFieldRoot,
  ProgressIndicator,
  ProgressRoot,
  RadioGroupItem,
  RadioGroupRoot,
  SliderRange,
  SliderRoot,
  SliderThumb,
  SliderTrack,
  SwitchRoot,
  SwitchThumb,
  TabsContent,
  TabsList,
  TabsRoot,
  TabsTrigger,
  Toggle,
  ToggleGroupItem,
  ToggleGroupRoot
} from 'reka-ui'
import type { Component } from 'vue'

import {
  booleanOf,
  groupOf,
  INPUT_RESET,
  type ControlModel,
  type ControlRole
} from '@kalka/dom-css/export'
import { numberSettings, type BehaviourNumberSettings } from '@kalka/scene-graph'

import { isDisabled, type ControlState, type IslandState } from '#vue/canvas/islands/state'

type Props = Record<string, unknown>

/** How a control changes the element of a layer that is part of it. */
export interface ElementChanges {
  tag?: 'button' | 'input' | 'textarea'
  style?: Record<string, string | undefined>
  props?: Props
  /** Style properties the control's component sets itself, left out of the design's. */
  omit?: readonly string[]
  /** An input holds its text itself, so the layers inside are not drawn. */
  empty?: boolean
}

/** What makes a layer part of a control that works. */
export interface LiveLayer extends ElementChanges {
  /** The Reka UI parts that render through the layer's element, outermost first. */
  parts?: ReadonlyArray<{ component: Component; props?: Props }>
}

interface LiveControls {
  roles: ReadonlyMap<string, ControlRole>
  state: IslandState
}

/** A control while it runs. */
interface Running {
  control: ControlModel
  live: LiveControls
  state: ControlState
  off: boolean
  /** The range of a slider, progress or number field. */
  range: BehaviourNumberSettings | undefined
}

function stateOf({ state }: LiveControls, { path }: ControlModel): ControlState {
  const held = state.get(path)
  if (!held) throw new Error(`No state for control ${path}`)
  return held
}

function running(control: ControlModel, live: LiveControls): Running {
  const state = stateOf(live, control)
  const range = numberSettings(control.behaviour, 'value') ?? undefined
  return { control, live, state, off: isDisabled(control, state), range }
}

/**
 * Handlers that show a control hovered, pressed and focused. Focus shows from the keyboard, as
 * `:focus-visible` does, or from any press on a field.
 */
function showsPointer(state: ControlState, isField = false): Props {
  const set = (changes: Partial<ControlState>) => () => {
    Object.assign(state, changes)
  }
  return {
    onPointerenter: set({ hovered: true }),
    onPointerleave: set({ hovered: false, pressed: false }),
    onPointerdown: set({ pressed: true }),
    onPointerup: set({ pressed: false }),
    onFocusout: set({ focused: false }),
    onFocusin({ target }: FocusEvent) {
      state.focused = isField || (target instanceof Element && target.matches(':focus-visible'))
    }
  }
}

function button(props: Props = {}): ElementChanges {
  return { tag: 'button', props: { type: 'button', ...props } }
}

/** A control that is on or off, as a button that a Reka part flips. */
function onOff(component: Component) {
  return ({ state, off }: Running): LiveLayer => ({
    ...button(showsPointer(state)),
    parts: [
      {
        component,
        props: {
          disabled: off,
          modelValue: state.booleans.value ?? false,
          'onUpdate:modelValue': (isOn: boolean) => {
            state.booleans.value = isOn
          }
        }
      }
    ]
  })
}

/** A group whose items turn on one at a time. */
function oneOf(component: Component, own: (running: Running) => Props) {
  return (group: Running): LiveLayer => {
    function choose(value: unknown) {
      const choice = typeof value === 'string' || typeof value === 'number' ? String(value) : ''
      group.state.choice = choice
      for (const [index, item] of group.control.items.entries()) {
        const turnsOn = item.kind === 'collapsible' ? 'open' : 'value'
        stateOf(group.live, item).booleans[turnsOn] = String(index) === choice
      }
    }
    const props = { modelValue: group.state.choice, 'onUpdate:modelValue': choose, ...own(group) }
    return { parts: [{ component, props }] }
  }
}

/** A field you type in: its box lights up with the focus, whichever way it came. */
function field({ state }: Running): LiveLayer {
  return { props: showsPointer(state, true) }
}

/** The layer a control starts at, by the control's kind. */
const ROOTS: Partial<Record<ControlModel['kind'], (running: Running) => LiveLayer>> = {
  button: ({ state, off }) => button({ ...showsPointer(state), disabled: off }),
  switch: onOff(SwitchRoot),
  toggle: onOff(Toggle),
  checkbox: onOff(CheckboxRoot),
  // A radio on its own has no group to turn it off again.
  radio: ({ state, off }) =>
    button({
      ...showsPointer(state),
      role: 'radio',
      'aria-checked': state.booleans.value ?? false,
      disabled: off,
      onClick() {
        state.booleans.value = true
      }
    }),
  radioGroup: oneOf(RadioGroupRoot, ({ off }) => ({ disabled: off })),
  toggleGroup: oneOf(ToggleGroupRoot, () => ({ type: 'single' })),
  accordion: oneOf(AccordionRoot, () => ({ type: 'single', collapsible: true })),
  tabs: ({ state }) => ({
    parts: [
      {
        component: TabsRoot,
        props: {
          modelValue: state.choice,
          'onUpdate:modelValue': (value: string | number) => {
            state.choice = String(value)
          }
        }
      }
    ]
  }),
  collapsible: ({ state, off }) => ({
    props: showsPointer(state),
    parts: [
      {
        component: CollapsibleRoot,
        props: {
          disabled: off,
          open: state.booleans.open ?? false,
          'onUpdate:open': (isOpen: boolean) => {
            state.booleans.open = isOpen
          }
        }
      }
    ]
  }),
  slider: ({ state, off, range }) => ({
    props: showsPointer(state),
    parts: [
      {
        component: SliderRoot,
        props: {
          min: range?.min,
          max: range?.max,
          step: range?.step,
          disabled: off,
          modelValue: [state.number],
          'onUpdate:modelValue': (values: number[] | undefined) => {
            state.number = values?.[0] ?? state.number
          }
        }
      }
    ]
  }),
  progress: ({ state, range }) => ({
    parts: [{ component: ProgressRoot, props: { modelValue: state.number, max: range?.max } }]
  }),
  textField: field,
  textarea: field,
  numberField: (running) => ({
    ...field(running),
    parts: [
      {
        component: NumberFieldRoot,
        props: {
          min: running.range?.min,
          max: running.range?.max,
          step: running.range?.step,
          disabled: running.off,
          modelValue: running.state.number,
          'onUpdate:modelValue': (value: number) => {
            if (Number.isFinite(value)) running.state.number = value
          }
        }
      }
    ]
  })
}

/** What a radio, toggle or accordion section renders as; its value is its index in the group. */
function itemLayer({ group, index }: Extract<ControlRole, { type: 'item' }>, item: Running) {
  const props = { value: String(index) }
  const pointer = showsPointer(item.state)
  if (group.kind === 'radioGroup')
    return { ...button(pointer), parts: [{ component: RadioGroupItem, props }] }
  if (group.kind === 'toggleGroup')
    return { ...button(pointer), parts: [{ component: ToggleGroupItem, props }] }
  return { props: pointer, parts: [{ component: AccordionItem, props }] }
}

/** How full a progress bar is drawn, from 0 to 1. */
function progress({ state, range }: Running): number {
  if (!range || range.max <= range.min) return 0
  return Math.min(1, Math.max(0, (state.number - range.min) / (range.max - range.min)))
}

/** What opens and closes a collapsible, or an accordion's item, and what it shows. */
function disclosure(part: string, { control, live }: Running): LiveLayer {
  const isInAccordion = groupOf(live.roles, control)?.kind === 'accordion'
  if (part === 'content')
    return { parts: [{ component: isInAccordion ? AccordionContent : CollapsibleContent }] }
  if (part !== 'trigger') return {}
  const trigger = isInAccordion
    ? [{ component: AccordionHeader }, { component: AccordionTrigger }]
    : [{ component: CollapsibleTrigger }]
  return { ...button(), parts: trigger }
}

/** The named parts of a control. The slider places its own range and thumb. */
function partLayer(part: string, control: Running): LiveLayer {
  switch (`${control.control.kind} ${part}`) {
    case 'slider track':
      return { parts: [{ component: SliderTrack }] }
    case 'slider range':
      return { parts: [{ component: SliderRange }], omit: ['left', 'width'] }
    case 'slider thumb':
      return { parts: [{ component: SliderThumb }], omit: ['left', 'transform'] }
    case 'switch thumb':
      return { parts: [{ component: SwitchThumb }] }
    case 'progress indicator':
      return {
        parts: [{ component: ProgressIndicator }],
        style: { width: `${progress(control) * 100}%` }
      }
    case 'tabs list':
      return { parts: [{ component: TabsList }] }
    case 'numberField increment':
      return { ...button(), parts: [{ component: NumberFieldIncrement }] }
  }
  // A number field's other part takes away, by whatever name.
  if (control.control.kind === 'numberField')
    return { ...button(), parts: [{ component: NumberFieldDecrement }] }
  return control.control.kind === 'collapsible' ? disclosure(part, control) : {}
}

/** Swaps a field's text layer for an `input` that keeps its style. */
function inputLayer(valueId: string, { control, state, off }: Running): LiveLayer {
  const input = { style: INPUT_RESET, empty: true }
  if (control.kind === 'numberField')
    return {
      ...input,
      tag: 'input',
      props: { disabled: off },
      parts: [{ component: NumberFieldInput }]
    }
  const designed = Object.hasOwn(control.texts, valueId)
    ? control.texts[valueId].designed
    : undefined
  return {
    ...input,
    tag: control.kind === 'textarea' ? 'textarea' : 'input',
    props: {
      disabled: off,
      value: state.texts[valueId] ?? '',
      placeholder: booleanOf(control, 'filled') ? designed : undefined,
      onInput({ target }: Event) {
        if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement)
          state.texts[valueId] = target.value
      }
    }
  }
}

/** What a layer becomes for the control it is part of, as the control is now. */
export function liveLayer(role: ControlRole, live: LiveControls): LiveLayer {
  const control = running(role.control, live)
  switch (role.type) {
    case 'root':
      return ROOTS[role.control.kind]?.(control) ?? {}
    case 'item':
      return itemLayer(role, control)
    case 'part':
      return partLayer(role.part, control)
    case 'trigger':
      return {
        ...button(),
        parts: [{ component: TabsTrigger, props: { value: String(role.index) } }]
      }
    case 'panel':
      return { parts: [{ component: TabsContent, props: { value: String(role.index) } }] }
  }
  return inputLayer(role.valueId, control)
}
