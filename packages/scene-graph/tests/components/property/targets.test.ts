import { expect, test } from 'bun:test'

import { drivenBy } from '#scene-graph-tests/helpers/properties'
import { box, component, stage } from '#scene-graph-tests/helpers/stage'

import { findComponentPropertyTarget } from '@kalka/scene-graph'

test('the layer that a property sets is found wherever it is in the instance', () => {
  const s = stage(component('Card', {}, box('Shown', drivenBy('show', 'VISIBLE')), box('Other')))
  const instance = s.instance('Card')
  const shown = s.within(instance, 'Shown')
  s.graph.setNodeFieldsRaw(instance.id, { childIds: instance.childIds.toReversed() })
  expect(findComponentPropertyTarget(s.graph, instance, 'show')?.node).toBe(shown)
})
