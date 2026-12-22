import { describe, expect, test } from 'bun:test'

import { exposableInstances, exposedInstances, type SceneNode } from '@kalka/scene-graph'

import { component, frame, stage, use } from '../helpers/stage'

const names = (nodes: SceneNode[]) => nodes.map(({ name }) => name)

/** A card with a button in its footer, which has an icon, and an icon of its own. */
function card() {
  const s = stage(
    component('Icon'),
    component('Button', {}, use('Icon')),
    component(
      'Card',
      {},
      frame('Footer', {}, use('Button', { name: 'Action' })),
      use('Icon', { name: 'Badge' })
    )
  )
  const expose = (name: string) => s.graph.updateNode(s.id(name), { isExposedInstance: true })
  return { s, expose }
}

describe('the instances that a component can expose', () => {
  test('are those in its own layers, but not those inside them', () => {
    const { s } = card()
    expect(names(exposableInstances(s.graph, s.id('Card')))).toEqual(['Action', 'Badge'])
  })

  test('are found in an instance of it, however deep they are there', () => {
    const { s, expose } = card()
    expose('Action')
    const instance = s.instance('Card')
    expect(exposedInstances(s.graph, instance)).toEqual([s.within(instance, 'Footer', 'Action')])
  })

  test('are also found if they were exposed after the instance was made', () => {
    const { s, expose } = card()
    const instance = s.instance('Card')
    expect(exposedInstances(s.graph, instance)).toEqual([])
    expose('Badge')
    expose('Action')
    expect(names(exposedInstances(s.graph, instance))).toEqual(['Action', 'Badge'])
  })
})
