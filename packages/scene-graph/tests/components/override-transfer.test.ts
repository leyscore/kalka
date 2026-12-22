import { expect, test } from 'bun:test'

import { createInstanceOverrideState, remapInstanceOverrideState } from '@kalka/scene-graph'

/** What an instance changed, on itself and in the layers it holds. */
function changes(self: Record<string, unknown>, inside: Record<string, Record<string, unknown>>) {
  const state = createInstanceOverrideState()
  for (const [field, value] of Object.entries(self)) state.self.set(field, value)
  for (const [id, fields] of Object.entries(inside))
    state.descendants.set(id, new Map(Object.entries(fields)))
  return state
}

test('copied changes name layers and variables by their new ids, and nothing else', () => {
  const plain = { text: 'icon', visible: false, fills: [{ marker: 'icon' }] }
  const original = changes(
    { componentId: 'icon', text: 'icon' },
    {
      label: {
        ...plain,
        sourceComponentId: 'icon',
        'boundVariables/paddingLeft': 'gap',
        'boundVariables/paddingRight': undefined
      }
    }
  )
  const before = structuredClone(original)
  const copy = remapInstanceOverrideState(original, {
    node: (id) => `new ${id}`,
    variable: (id) => `other ${id}`
  })

  expect(copy).toEqual(
    changes(
      { componentId: 'new icon', text: 'icon' },
      {
        'new label': {
          ...plain,
          sourceComponentId: 'new icon',
          'boundVariables/paddingLeft': 'other gap',
          'boundVariables/paddingRight': undefined
        }
      }
    )
  )
  expect(original).toEqual(before)
})

test('changes in two layers cannot be copied to one', () => {
  const toOne = { node: () => 'same', variable: (id: string) => id }
  expect(() => remapInstanceOverrideState(changes({}, { a: {}, b: {} }), toOne)).toThrow(
    'Duplicate remapped override target'
  )
})
