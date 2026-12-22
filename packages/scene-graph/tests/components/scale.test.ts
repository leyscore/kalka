import { expect, test } from 'bun:test'

import { rescaleNodeTree, type SceneNode } from '@kalka/scene-graph'

import { at, box, component, stage, use } from '../helpers/stage'

/**
 * A placed card, scaled, that shows a badge which its component already shows at half size. The
 * scales multiply.
 */
function scaledTwice(badge: Partial<SceneNode>, scale: number) {
  const s = stage(
    component('Badge', badge, box('Dot', at(0, 0, 20))),
    component('Card', {}, use('Badge'))
  )
  const inCard = s.within(s.layer('Card'), 'Badge')
  rescaleNodeTree(s.graph, inCard.id, 0.5)
  const card = s.instance('Card')
  rescaleNodeTree(s.graph, card.id, scale)
  return {
    s,
    inCard,
    placed: s.within(card, 'Badge'),
    sync: (...names: string[]) => {
      for (const name of names) s.graph.syncInstances(s.id(name))
    }
  }
}

test('a change of a component is scaled for each place that shows it', () => {
  const { s, inCard, placed, sync } = scaledTwice({ paddingTop: 4 }, 0.5)
  expect(placed.componentScale).toBe(0.25)

  s.graph.updateNode(s.id('Badge'), { paddingTop: 8 })
  sync('Badge')
  expect(inCard.paddingTop).toBe(4)
  sync('Card')
  expect(placed.paddingTop).toBe(2)
  expect(s.within(placed, 'Dot').width).toBe(5)

  s.draw(s.id('Badge'), box('Late', at(0, 0, 12, 16)))
  sync('Badge', 'Card')
  expect(s.within(placed, 'Late')).toMatchObject({ width: 3, height: 4, componentScale: 0.25 })
})

test('scaling an instance in a component scales it wherever that is placed', () => {
  const badge = { ...at(0, 0, 50, 28), paddingLeft: 20, paddingRight: 10 }
  const { s, inCard, placed, sync } = scaledTwice(badge, 0.25)
  expect(placed.width).toBe(6.25)

  rescaleNodeTree(s.graph, inCard.id, 2)
  sync('Card')
  const scaled = { width: 12.5, height: 7, paddingLeft: 5, paddingRight: 2.5 }
  expect(placed).toMatchObject({ ...scaled, componentScale: 0.25 })
  expect(s.within(placed, 'Dot').componentScale).toBe(0.25)
})

test('variables bound to lengths are scaled along, but not those bound to an opacity', () => {
  const { graph, page } = stage()
  const { id } = graph.createNode('INSTANCE', page, {
    componentScale: 0.5,
    boundVariables: { paddingLeft: 'gap', opacity: 'faint' },
    variableBindingScales: { paddingLeft: 0.25, opacity: 0.01 },
    variableAssignmentScales: { paddingLeft: 0.5, opacity: 0.01 }
  })
  rescaleNodeTree(graph, id, 0.5)
  expect(graph.getNode(id)).toMatchObject({
    componentScale: 0.25,
    variableBindingScales: { paddingLeft: 0.125, opacity: 0.01 },
    variableAssignmentScales: { paddingLeft: 0.25, opacity: 0.01 }
  })
})
