import { describe, expect, test } from 'bun:test'

import { behaviourFromSpec, behaviourToSpec, guessOnOff } from '@kalka/scene-graph'

import { defines } from '../helpers/properties'
import { component, stage, variants } from '../helpers/stage'
import { switchSet } from './switch'

type Spec = Parameters<typeof behaviourFromSpec>[2]

test('a behaviour told by names is kept by ids, and told by names again', () => {
  const { graph, set } = switchSet()
  const parts = { thumb: 'Thumb' }
  const behaviour = behaviourFromSpec(graph, set, {
    kind: 'switch',
    values: { value: 'State' },
    parts,
    states: 'Look'
  })
  const looks = { rest: 'Default', hover: 'Hover' }
  expect(behaviour).toMatchObject({
    booleans: { value: { propertyId: 'state', on: 'On', off: 'Off' } },
    parts: { thumb: 'thumb' }
  })
  expect(behaviour.states).toEqual({ propertyId: 'look', ...looks })

  expect(behaviourToSpec(graph, set, behaviour)).toEqual({
    kind: 'switch',
    values: { value: { property: 'State', on: 'On', off: 'Off' } },
    parts,
    states: { property: 'Look', ...looks }
  })
})

// The switch of the shadcn/ui community kit is saved like this.
test('the values of a property that lists none are those of the variants', () => {
  const inState = (state: string) => component(state, { componentPropertyValues: { state } })
  const { graph, layer } = stage(
    variants('Switch', defines(['state', 'VARIANT', '']), inState('off'), inState('on'))
  )
  const spec: Spec = { kind: 'switch', values: { value: 'state' } }
  const { booleans } = behaviourFromSpec(graph, layer('Switch'), spec)
  expect(booleans.value).toEqual({ propertyId: 'state', on: 'on', off: 'off' })
})

test.each([
  [['Off', 'On'], 'On', 'Off'],
  [['False', 'True'], 'True', 'False'],
  // Neither name says which is which, so the first one is on.
  [['Small', 'Large'], 'Small', 'Large']
])('of %p, on is %s and off is %s', (values, on, off) => {
  expect(guessOnOff(values)).toEqual({ on, off })
})

describe('a behaviour is refused, with what the component has instead', () => {
  const faults: [string, Spec, string][] = [
    [
      'for an unknown property',
      { kind: 'switch', values: { value: 'Checked' } },
      'needs a VARIANT or BOOLEAN property named "Checked"; the component has "State", "Look"'
    ],
    [
      'for an unknown part',
      { kind: 'switch', parts: { knob: 'Thumb' } },
      'A switch has no part "knob"; it has "thumb"'
    ],
    [
      'for an unknown value',
      { kind: 'switch', values: { value: { property: 'State', on: 'Enabled' } } },
      '"State" has no value "Enabled"; it has Off, On'
    ],
    [
      'for numbers in reverse order',
      { kind: 'slider', numbers: { value: { min: 10, max: 5 } } },
      '"value" needs max above min and a positive step'
    ],
    [
      'for two parts in one slot',
      { kind: 'slider', parts: { track: 'Thumb', thumb: 'Thumb' } },
      '"Thumb" is already the track; a slot draws one part'
    ]
  ]
  test.each(faults)('%s', (_, spec, message) => {
    const { graph, set } = switchSet()
    expect(() => behaviourFromSpec(graph, set, spec)).toThrow(message)
  })
})
