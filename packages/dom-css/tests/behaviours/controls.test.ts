import { expect, test } from 'bun:test'

import { draw, frame, use } from '#dom-css-tests/drawing'
import { behaviourArgs } from '#dom-css/behaviours/args'
import { behaviourControls, booleanOf } from '#dom-css/behaviours/controls'
import { controlRoles } from '#dom-css/behaviours/roles'

import { emptyBehaviour } from '@kalka/scene-graph'

import { badgeSet, drawVariants, switchSet } from './library'

/** A card with the switch in it, drawn on and named Wifi. */
function wifiCard() {
  const { graph, set } = switchSet()
  const on = graph.getChildren(set.id).find(({ name }) => name.startsWith('State=On'))
  if (!on) throw new Error('The switch is not drawn on')
  const card = draw(graph, graph.getPages()[0].id, frame('Card', {}, use(on, 'Wifi')))
  return behaviourControls(graph, card.id)
}

test('the controls in a layer are found by their path, as the design shows them', () => {
  const [[path, wifi], ...others] = wifiCard()
  expect(others).toEqual([])
  expect(path).toBe('Wifi')
  expect(wifi.kind).toBe('switch')
  expect(booleanOf(wifi, 'value')).toMatchObject({ designed: true })
  // A switch has nothing to open.
  expect(booleanOf(wifi, 'open')).toBeUndefined()
})

test('the layer of a control is its root, and the one it names is a part of it', () => {
  const roles = controlRoles(wifiCard())
  expect(Array.from(roles, ([path, { type }]) => [path, type])).toEqual([
    ['Wifi', 'root'],
    ['Wifi/Thumb', 'part']
  ])
})

/** A toggle that this property says whether it is pressed. */
function toggleWith(options: string[]) {
  return drawVariants('Toggle', {
    axes: { Pressed: options },
    behaviour: {
      ...emptyBehaviour('toggle'),
      booleans: { value: { propertyId: 'pressed', on: 'Yes', off: 'No' } }
    },
    look: () => null
  })
}

test('a property that is on or off is a prop, by the name that Reka has for it', () => {
  const { graph, set } = toggleWith(['No', 'Yes'])
  const { booleans } = behaviourArgs(graph, set) ?? {}
  expect(Object.fromEntries(booleans ?? [])).toEqual({
    Pressed: { name: 'pressed', on: 'Yes', off: 'No' }
  })
})

test('a property that can be something else too is no such prop', () => {
  const { graph, set } = toggleWith(['No', 'Yes', 'Mixed'])
  expect(behaviourArgs(graph, set)).toMatchObject({ booleans: new Map() })
})

test('a component without a behaviour has no props of one', () => {
  const { graph, set } = badgeSet()
  expect(behaviourArgs(graph, set)).toBeNull()
})
