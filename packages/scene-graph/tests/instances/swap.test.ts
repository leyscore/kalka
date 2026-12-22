import { expect, test } from 'bun:test'

import { component, stage, variants } from '../helpers/stage'

// Figma renames it too. A view that shows other variants asks not to, since it finds layers by path.
test.each([
  ['takes the name of its new component', undefined, 'On'],
  ['keeps its name if asked to', { keepName: true }, 'Off']
])('an instance with the name of its component %s', (_, options, name) => {
  const s = stage(variants('Switch', {}, component('Off'), component('On')))
  const instance = s.instance('Off')
  s.graph.swapInstanceComponent(instance.id, s.id('On'), options)
  expect(s.graph.getNode(instance.id)).toMatchObject({ name, componentId: s.id('On') })
})
