import { expect, test } from 'bun:test'

import { add } from '#core-tests/helpers/sketch'

import { createEditor } from '@kalka/core/editor'
import {
  emptyBehaviour,
  guessInteractionStates,
  missingBindings,
  readBehaviour,
  type SceneGraph
} from '@kalka/scene-graph'

import { named, reopen } from './reopen'

function behaviourOf(graph: SceneGraph, name: string) {
  const owner = named(graph, name)
  const behaviour = readBehaviour(owner)
  if (!behaviour) throw new Error(`"${name}" does nothing`)
  return { behaviour, missing: missingBindings(graph, owner, behaviour), owner }
}

// A behaviour names the properties it reads and sets by id, and saving gives them new ones.
test('a text field still knows its properties once it is saved and opened again', async () => {
  const editor = createEditor()
  const { graph } = editor
  const states = ['Default', 'Focus']
  const variants = states.flatMap((state) => [
    { Filled: 'No', Interaction: state },
    { Filled: 'Yes', Interaction: state }
  ])
  const field = add(graph, 'COMPONENT_SET', 'Field', {
    componentPropertyDefinitions: [
      {
        id: 'filled',
        name: 'Filled',
        type: 'VARIANT',
        defaultValue: 'No',
        variantOptions: ['No', 'Yes']
      },
      {
        id: 'interaction',
        name: 'Interaction',
        type: 'VARIANT',
        defaultValue: 'Default',
        variantOptions: states
      },
      { id: 'value', name: 'Value', type: 'TEXT', defaultValue: 'Email' }
    ]
  })
  for (const values of variants) {
    const name = `Filled=${values.Filled}, Interaction=${values.Interaction}`
    const variant = add(graph, 'COMPONENT', name, { componentPropertyValues: values }, field)
    const componentPropertyReferences = [{ propertyId: 'value', field: 'TEXT' as const }]
    add(graph, 'TEXT', 'Text', { text: 'Email', componentPropertyReferences }, variant)
  }
  editor.setBehaviour(field.id, {
    ...emptyBehaviour('textField'),
    texts: { value: { propertyId: 'value' } },
    booleans: { filled: { propertyId: 'filled', on: 'Yes', off: 'No' } },
    states: guessInteractionStates('interaction', states)
  })
  expect(behaviourOf(graph, 'Field').missing).toEqual([])

  const { behaviour, missing, owner } = behaviourOf(await reopen(graph), 'Field')
  expect(missing).toEqual([])
  const idOf = (property: string) => {
    const definition = owner.componentPropertyDefinitions.find(({ name }) => name === property)
    if (!definition) throw new Error(`No property "${property}"`)
    return definition.id
  }
  expect(behaviour).toMatchObject({
    texts: { value: { propertyId: idOf('Value') } },
    booleans: { filled: { propertyId: idOf('Filled') } },
    states: { propertyId: idOf('Interaction') }
  })
  // In the document that was saved they have the ids they had.
  expect(behaviourOf(graph, 'Field').behaviour.texts.value.propertyId).toBe('value')
})
