import { expect, test } from 'bun:test'

import type { StateElement } from '#dom-css/behaviours/states/types'
import { activeTriggers, childElements } from '#dom-css/export/components/repeats'
import type { DesignStyleDeclaration } from '#dom-css/types'

function layer(name: string, base: DesignStyleDeclaration, ...children: StateElement[]) {
  const element: StateElement = {
    type: 'element',
    key: name,
    kind: undefined,
    name,
    tagName: 'div',
    attrs: {},
    base,
    rules: [],
    children
  }
  return element
}

/** The styles of a trigger and of the two layers in it, by name. */
interface Look {
  Trigger: DesignStyleDeclaration
  Icon: DesignStyleDeclaration
  Label: DesignStyleDeclaration
}

const partsOf = (trigger: StateElement) => [trigger, ...childElements(trigger)]
const atRest = (trigger: StateElement) =>
  Object.fromEntries(partsOf(trigger).map(({ name, base }) => [name, base]))
/** What each layer adds while its trigger, and no other, is active. */
const whileActive = (trigger: StateElement) =>
  Object.fromEntries(
    partsOf(trigger).map(({ name, rules }) => {
      const own = rules.filter(({ on, conditions }) => {
        const [first] = conditions
        return on === trigger && first?.type === 'state' && first.value === 'active'
      })
      return [name, own.length === 1 ? own[0].style : own]
    })
  )

test('every tab takes the look of the first one while active, and has its own at rest', () => {
  const trigger = ({ Trigger, Icon, Label }: Look) =>
    layer('Trigger', Trigger, layer('Icon', Icon), layer('Label', Label))
  const resting: Look = {
    Trigger: { 'background-color': '#eee' },
    Icon: { color: '#555' },
    Label: { color: '#333', 'font-weight': '400' }
  }
  const active: Look = {
    Trigger: { 'background-color': '#111' },
    Icon: { color: '#999' },
    Label: { color: '#fff', 'font-weight': '400' }
  }
  // Drawn unlike the others: bold, and with its label before its icon.
  const bold = { color: '#333', 'font-weight': '700' }
  const first = trigger(active)
  const second = trigger(resting)
  const third = trigger({ ...resting, Label: bold })
  third.children.reverse()

  const roles = [first, second, third].map((element, index) => {
    const role = { part: 'trigger', value: `${index}` } as const
    return [element, role] as const
  })
  activeTriggers(new Map(roles))

  // The first was drawn active, so its rest is that of the others.
  expect(atRest(first)).toEqual(atRest(second))
  expect(atRest(second)).toEqual({ ...resting })
  expect(atRest(third)).toEqual({ ...resting, Label: bold })
  const changed = { ...active, Label: { color: '#fff' } }
  expect(whileActive(first)).toEqual(changed)
  expect(whileActive(second)).toEqual(changed)
  // Its layers are matched by name, and it loses its bold.
  expect(whileActive(third)).toEqual({ ...active })
})
