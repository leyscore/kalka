import { describe, expect, test } from 'bun:test'

import { assigns, defines, drivenBy } from '#scene-graph-tests/helpers/properties'
import { box, component, stage, text, use } from '#scene-graph-tests/helpers/stage'

const LABEL = text('Label', { text: 'Default', ...drivenBy('label', 'TEXT') })
const NAV_ITEM = component(
  'Nav item',
  defines(['label', 'TEXT', 'Default'], ['badge', 'BOOLEAN', 'true'])
)

// The layers of these tests join their component once it has instances.
describe('a layer added to a component is set up in each instance', () => {
  test.each([
    ['as the instance asks', { label: 'Assigned', badge: 'false' }, 'Assigned', false],
    ['by default if it asks for nothing', {}, 'Default', true]
  ])('%s', (_, assigned, label, visible) => {
    const s = stage(NAV_ITEM)
    const instance = s.instance('Nav item')
    s.graph.updateNode(instance.id, assigns(assigned))
    s.draw(s.id('Nav item'), LABEL, box('Badge', drivenBy('badge', 'VISIBLE')))
    s.graph.syncInstances(s.id('Nav item'))

    expect(s.within(instance, 'Label').text).toBe(label)
    expect(s.within(instance, 'Badge').visible).toBe(visible)
  })
})

describe('what an instance asks for reaches a layer in a nested instance', () => {
  /** The text of a layer added to `Inner`, in an instance of `Outer` that sets its property. */
  function innerText(...sketches: Parameters<typeof stage>) {
    const s = stage(...sketches)
    const instance = s.instance('Outer')
    s.graph.updateNode(instance.id, assigns({ label: 'Assigned' }))
    s.draw(s.id('Inner'), LABEL)
    for (const name of ['Inner', 'Outer']) s.graph.syncInstances(s.id(name))

    const nested = s.graph.getChildren(instance.id).find(({ type }) => type === 'INSTANCE')
    return nested && s.within(nested, 'Label').text
  }
  const label = defines(['label', 'TEXT', 'Default'])

  test('unless the nested component has a property with the same id', () => {
    const outer = component('Outer', label, use('Inner'))
    expect(innerText(component('Inner', label), outer)).toBe('Default')
  })

  // Only a component set defines properties for the components in it.
  test('also if that component is made inside the outer one', () => {
    const outer = component('Outer', label, component('Inner'), use('Inner'))
    expect(innerText(outer)).toBe('Assigned')
  })
})
