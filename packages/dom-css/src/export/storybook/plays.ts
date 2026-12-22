import dedent from 'dedent'

import { es } from '@kalka/emit'

import type { GeneratedKind } from '../components/kinds'
import { STEPPERS } from '../components/markup'
import { valueOf, type ComponentModel, type ComponentNode } from '../components/types'

/** Play functions that use a generated component the way a person would, and check it follows. */

/** Reka and Radix put the state a click leads to in `data-state`. */
const CLICK = es.parseExpression(dedent`
  async ({ canvas, userEvent }) => {
    const control = canvas.getByRole($role)
    await userEvent.click(control)
    await expect(control).toHaveAttribute('data-state', $state)
  }
`)

/** What is clicked, by its ARIA role, and the state it is in from then on. */
const CLICKED: Partial<Record<GeneratedKind, [role: string, state: string]>> = {
  switch: ['switch', 'checked'],
  checkbox: ['checkbox', 'checked'],
  toggle: ['button', 'on'],
  collapsible: ['button', 'open']
}

/** The Home key takes a slider to its minimum, in Reka and Radix alike. */
const SLIDE = es.parseExpression(dedent`
  async ({ canvas, userEvent }) => {
    const thumb = canvas.getByRole('slider')
    thumb.focus()
    await userEvent.keyboard('{Home}')
    await expect(thumb).toHaveAttribute('aria-valuenow', $min)
  }
`)

/** Steppers have the same names everywhere, while arrow keys do nothing in a native input here. */
const STEP = es.parseExpression(dedent`
  async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: $stepper }))
    await expect(canvas.getByRole('spinbutton')).toHaveDisplayValue($value)
  }
`)

const TYPE = es.parseExpression(dedent`
  async ({ canvas, userEvent }) => {
    const field = canvas.getByRole('textbox')
    await userEvent.clear(field)
    await userEvent.type(field, 'Hello')
    await expect(field).toHaveValue('Hello')
  }
`)

const hasPart = (node: ComponentNode, part: string): boolean =>
  node.type === 'element' &&
  (node.part === part || node.children.some((child) => hasPart(child, part)))

/** The play function for a component's first story, if there is something to do with it. */
export function playFunction(component: ComponentModel): es.SyntaxNode | undefined {
  const { kind, tree } = component
  const clicked = CLICKED[kind]
  if (clicked)
    return es.fill(CLICK, { $role: es.string(clicked[0]), $state: es.string(clicked[1]) })
  if (valueOf(component, 'text')) return TYPE
  const number = valueOf(component, 'number')
  if (!number) return undefined
  if (kind === 'slider') return es.fill(SLIDE, { $min: es.string(String(number.min)) })
  if (kind !== 'numberField') return undefined
  // One step up, unless the field starts too high for it.
  const up = number.default + number.step <= number.max
  const part = up ? 'increment' : 'decrement'
  if (!hasPart(tree, part)) return undefined
  const value = up ? number.default + number.step : number.default - number.step
  return es.fill(STEP, {
    $stepper: es.string(STEPPERS[part]?.label ?? ''),
    $value: es.string(String(value))
  })
}
