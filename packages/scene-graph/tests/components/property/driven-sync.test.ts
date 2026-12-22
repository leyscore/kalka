import { expect, test } from 'bun:test'

import { assigns, defines, drivenBy } from '#scene-graph-tests/helpers/properties'
import { component, stage, text } from '#scene-graph-tests/helpers/stage'

/** Changes the label of a component, and gives the one in an instance after a sync. */
function labelAfter(changes: { text?: string; opacity?: number }, assigned?: string, id = 'label') {
  const s = stage(
    component(
      'Nav item',
      defines([id, 'TEXT', 'Default']),
      text('Label', { text: 'Default', ...drivenBy(id, 'TEXT') })
    )
  )
  const instance = s.instance('Nav item')
  const label = s.within(instance, 'Label')
  if (assigned) {
    s.graph.updateNode(instance.id, assigns({ [id]: assigned }))
    s.graph.updateNode(label.id, { text: assigned })
  }
  s.graph.updateNode(s.id('Label'), changes)
  s.graph.syncInstances(s.id('Nav item'))
  return label
}

test('a sync keeps the text that the instance asks for, and brings the rest', () => {
  expect(labelAfter({}, 'Assigned').text).toBe('Assigned')
  expect(labelAfter({ opacity: 0.5 }, 'Assigned')).toMatchObject({ text: 'Assigned', opacity: 0.5 })
})

test('a sync brings the text of the component if the instance asks for none', () => {
  expect(labelAfter({ text: 'Edited' }).text).toBe('Edited')
})

// Ids come from documents, and every object has a `toString`.
test('what all objects have is not taken for a value that the instance asks for', () => {
  expect(labelAfter({ text: 'Edited' }, undefined, 'toString').text).toBe('Edited')
})
