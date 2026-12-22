import { describe, expect, test } from 'bun:test'

import { canCreateInstance, createsComponentCycle, cycleSafeParent } from '@kalka/scene-graph'

import { component, frame, stage, use, variants } from '../helpers/stage'

/** A card that shows a button, which shows an icon. */
const nested = () =>
  stage(
    component('Icon', {}, frame('In icon')),
    component('Button', {}, use('Icon', { name: 'Glyph' })),
    component('Card', {}, frame('Footer', {}, use('Button', { name: 'Action' })))
  )

describe('a component cannot show itself', () => {
  test.each([
    ['Icon', 'Card', true],
    ['Card', 'Card', false],
    ['Button', 'In icon', false]
  ])('so a new %s in %s is allowed: %p', (made, place, allowed) => {
    const { graph, id } = nested()
    expect(canCreateInstance(graph, id(made), id(place))).toBe(allowed)
  })

  test('also not inside an instance of it', () => {
    const s = nested()
    const action = s.within(s.instance('Card'), 'Footer', 'Action')
    const allowed = ['Button', 'Card'].map((name) =>
      canCreateInstance(s.graph, s.id(name), action.id)
    )
    expect(allowed).toEqual([false, false])
  })

  test('so making or swapping such an instance changes nothing', () => {
    const { graph, id, layer } = nested()
    const count = graph.nodeCount
    expect(graph.createInstance(id('Card'), id('Footer'))).toBeNull()
    expect(graph.createInstance(id('Button'), id('Icon'))).toBeNull()
    graph.swapInstanceComponent(id('Action'), id('Card'))
    expect(layer('Action').componentId).toBe(id('Button'))
    expect(graph.nodeCount).toBe(count)
  })

  test('so a new instance ignores fields that would make it one', () => {
    const { graph, id } = nested()
    const made = graph.createInstance(id('Icon'), id('Footer'), { componentId: id('Card') })
    expect(made?.componentId).toBe(id('Icon'))
  })
})

describe('moving layers', () => {
  test('makes a cycle if one shows the component it goes to, through any others', () => {
    const s = nested()
    s.draw(s.page, frame('Holder', {}, use('Card')))
    const cycles = (moved: string, to: string) => createsComponentCycle(s.graph, s.id(moved), to)
    expect(cycles('Holder', s.id('Card'))).toBe(true)
    expect(cycles('Holder', s.id('In icon'))).toBe(true)
    expect(cycles('Holder', s.page)).toBe(false)
    expect(cycles('In icon', s.id('Button'))).toBe(false)
  })

  test('makes one from an instance to another of its component, also once that is deleted', () => {
    const s = nested()
    const [outer, other] = [s.instance('Card'), s.instance('Card')]
    s.graph.deleteNode(s.id('Card'))
    expect(createsComponentCycle(s.graph, other.id, s.within(outer, 'Footer').id)).toBe(true)
  })

  test('takes them to the nearest layer around that can hold them all', () => {
    const { graph, id } = stage(
      component('Button'),
      frame('Outer', {}, component('Card', {}, frame('Footer')))
    )
    const parentFor = (moved: string) => cycleSafeParent(graph, id('Footer'), [id(moved)])
    expect(parentFor('Card')).toBe(id('Outer'))
    expect(parentFor('Button')).toBe(id('Footer'))
  })

  test('takes them past a component set, which holds nothing but variants', () => {
    const s = stage(
      component('Other'),
      variants('States', {}, component('Default', {}, frame('Inner')))
    )
    const parentFor = (from: string, moved: string) => cycleSafeParent(s.graph, s.id(from), [moved])
    expect(parentFor('Inner', s.instance('Default').id)).toBe(s.page)
    expect(parentFor('States', s.id('Other'))).toBe(s.id('States'))
  })
})
