import { describe, expect, test } from 'bun:test'

import {
  behaviourOwner,
  emptyBehaviour,
  guessInteractionStates,
  missingBindings,
  readBehaviour,
  type SceneNode,
  withBehaviour
} from '@kalka/scene-graph'

import { switchSet } from './switch'

type Behaviour = ReturnType<typeof emptyBehaviour>

const SLIDER = emptyBehaviour('slider')

/** What is read from a set once this was saved with it. */
function readAfter(pluginData: (set: SceneNode) => SceneNode['pluginData']) {
  const { graph, set } = switchSet()
  graph.updateNode(set.id, { pluginData: pluginData(set) })
  return readBehaviour(set)
}

test('a component set has the behaviour of its variants', () => {
  const { graph, set, layer } = switchSet()
  const owners = [set, layer('State=On')].map((node) => behaviourOwner(graph, node))
  expect(owners).toEqual([set, set])
})

describe('a saved behaviour', () => {
  test('is read as it was saved, until it is removed', () => {
    const { graph, set } = switchSet()
    const save = (behaviour: Behaviour | null) => {
      graph.updateNode(set.id, { pluginData: withBehaviour(set, behaviour) })
      return readBehaviour(set)
    }
    expect(save(SLIDER)).toEqual(SLIDER)
    expect(save(null)).toBeNull()
  })

  test.each([
    ['numbers in reverse order', { min: 100, max: 0, step: 1, default: 50 }],
    ['no step between its numbers', { min: 0, max: 100, step: 0, default: 50 }]
  ])('is not read with %s', (_, value) => {
    expect(readAfter((set) => withBehaviour(set, { ...SLIDER, numbers: { value } }))).toBeNull()
  })

  test('is not read if it is of an unknown kind', () => {
    const value = JSON.stringify({ kind: 'dial' })
    expect(readAfter(() => [{ pluginId: 'kalka', key: 'behaviour', value }])).toBeNull()
  })
})

describe('what a behaviour still has to be told', () => {
  const missing = (behaviour: Behaviour) => {
    const { graph, set } = switchSet()
    return missingBindings(graph, set, behaviour)
  }

  test('is for a switch the property that turns it on, and never its thumb', () => {
    const unbound = emptyBehaviour('switch')
    expect(missing(unbound)).toEqual(['value'])
    const bound = {
      ...unbound,
      booleans: { value: { propertyId: 'state', on: 'On', off: 'Off' } }
    }
    expect(missing(bound)).toEqual([])
    expect(missing({ ...bound, parts: { thumb: 'state' } })).toEqual([])
  })

  test('is for a slider the slots of its track and thumb, but not its numbers', () => {
    expect(SLIDER.numbers.value).toEqual({ min: 0, max: 100, step: 1, default: 50 })
    expect(missing(SLIDER)).toEqual(['track', 'thumb'])
    // The state is no slot.
    expect(missing({ ...SLIDER, parts: { track: 'state', thumb: 'thumb' } })).toEqual(['track'])
  })
})

test('the looks for hover, press and focus are guessed by the names of the variants', () => {
  const looks = { rest: 'Idle', hover: 'Hovered', pressed: 'Active', focus: 'Focus visible' }
  const guessed = guessInteractionStates('look', [...Object.values(looks), 'Big'])
  expect(guessed).toEqual({ propertyId: 'look', ...looks })
})
