import { drawnOn, type ControlModel } from '#dom-css/behaviours/controls'
import { INPUT_RESET } from '#dom-css/behaviours/reset'
import type { StateElement } from '#dom-css/behaviours/states/types'
import type { DesignStyleDeclaration } from '#dom-css/types'
import { omit } from 'es-toolkit/object'

import { numberSettings, type BehaviourNumberSettings } from '@kalka/scene-graph'

import { restyle } from '../components/placement'
import { isDisabled } from './drawings'

type Attributes = Record<string, string>

const rangeOf = ({ behaviour }: ControlModel) => numberSettings(behaviour, 'value')

/** The range of a number as an input says it, at the value it starts from. */
function rangeAttributes({ min, max, step, default: value }: BehaviourNumberSettings): Attributes {
  return { min: String(min), max: String(max), step: String(step), value: String(value) }
}

/** What the instance of a control is called, which its path ends with. */
const nameOf = ({ path }: ControlModel) =>
  decodeURIComponent((path.split('/').at(-1) ?? '').replace(/#\d+$/, ''))

/** Puts an input for a number in the place of the layer that shows it. */
function makeNumberInput(
  element: StateElement,
  control: ControlModel,
  range: BehaviourNumberSettings
): void {
  const { min, max } = range
  element.tagName = 'input'
  Object.assign(element.attrs, {
    type: 'number',
    ...rangeAttributes(range),
    'aria-label': nameOf(control)
  })
  // Words are as wide as they read; an input has to be told how wide it is.
  const width = `${Math.max(...[min, max].map((value) => String(value).length)) + 1}ch`
  element.base = {
    ...INPUT_RESET,
    width,
    appearance: 'textfield',
    ...omit(element.base, ['display', 'white-space'])
  }
}

/** Puts an input in the place of the layer that shows what is typed. */
function makeTextInput(element: StateElement, control: ControlModel, designed: string): void {
  // What the design draws as an empty field is what it says until something is typed.
  const isEmpty = drawnOn(control, 'filled') === false
  const { attrs, base } = element
  attrs.placeholder = isEmpty ? designed : ' '
  attrs['aria-label'] = designed
  if (control.kind === 'textarea') {
    element.tagName = 'textarea'
    if (!isEmpty) element.children = [{ type: 'text', text: designed }]
  } else {
    element.tagName = 'input'
    attrs.type = 'text'
    if (!isEmpty) attrs.value = designed
  }
  const room: DesignStyleDeclaration = { width: '100%', 'min-width': '0' }
  if (base.position === 'absolute')
    room.width = Object.hasOwn(base, 'left') ? `calc(100% - 2 * ${base.left})` : '100%'
  element.base = { ...INPUT_RESET, ...room, ...omit(base, ['display', 'white-space']) }
}

/** Has the layer that shows a value be the input that takes it. */
export function makeInput(element: StateElement, control: ControlModel, valueId: string): void {
  const range = control.kind === 'numberField' ? rangeOf(control) : null
  element.children = []
  if (range) makeNumberInput(element, control, range)
  else makeTextInput(element, control, control.texts[valueId].designed)
  if (isDisabled(control)) element.attrs.disabled = ''
}

/** How far along its range a value is, from 0 to 1. */
function shareOf(control: ControlModel): number {
  const range = rangeOf(control)
  if (!range || range.max <= range.min) return 0
  return Math.min(1, Math.max(0, (range.default - range.min) / (range.max - range.min)))
}

/** The custom property that a slider's parts follow, from 0 to 1. */
const FILL = '--fill'

/** Covers a slider with an input that no one sees, for the pointer and the keyboard to move. */
export function runSlider(root: StateElement, control: ControlModel): void {
  const range = rangeOf(control)
  const attrs: Attributes = { type: 'range', 'aria-label': root.name }
  if (range) Object.assign(attrs, rangeAttributes(range))
  if (isDisabled(control)) attrs.disabled = ''
  root.base = { position: 'relative', ...root.base, [FILL]: String(shareOf(control)) }
  root.children.push({
    type: 'element',
    key: `${root.key}/~input`,
    kind: undefined,
    name: 'Input',
    tagName: 'input',
    attrs,
    base: {
      position: 'absolute',
      inset: '0',
      width: '100%',
      height: '100%',
      margin: '0',
      opacity: '0',
      cursor: 'pointer'
    },
    rules: [],
    children: []
  })
}

/** Says of a progress bar how far it is. */
export function describeProgress(root: StateElement, control: ControlModel): void {
  const range = rangeOf(control)
  if (!range) return
  Object.assign(root.attrs, {
    role: 'progressbar',
    'aria-label': root.name,
    'aria-valuemin': String(range.min),
    'aria-valuemax': String(range.max),
    'aria-valuenow': String(range.default)
  })
}

/** Has a part go where the value says rather than where it is drawn. */
function follow(element: StateElement, style: DesignStyleDeclaration, undone: string[] = []): void {
  restyle(element, (declared) => omit(declared, [...Object.keys(style), ...undone]))
  element.base = { ...element.base, ...style }
}

/** Moves the parts of a slider or a progress bar with its value. */
export function followValue(element: StateElement, part: string, control: ControlModel): void {
  if (control.kind === 'progress') {
    if (part === 'indicator') follow(element, { width: `${shareOf(control) * 100}%` })
  } else if (part === 'range')
    follow(element, { position: 'absolute', left: '0', width: `calc(var(${FILL}) * 100%)` }, [
      'right'
    ])
  else if (part === 'thumb') {
    const width = Object.hasOwn(element.base, 'width') ? element.base.width : '0px'
    const left = `calc(var(${FILL}) * (100% - ${width}))`
    follow(element, { position: 'absolute', left }, ['right', 'transform'])
  }
}
