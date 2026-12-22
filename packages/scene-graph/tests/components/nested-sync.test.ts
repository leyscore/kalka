import { expect, test } from 'bun:test'

import { deleteInstanceOverride, recordInstanceOverride } from '@kalka/scene-graph'

import { component, stage, text, use } from '../helpers/stage'

test('a text changed in a nested instance is kept until that change is dropped', () => {
  const s = stage(
    component('Button', {}, text('Label', { text: 'Default' })),
    component('Card', {}, use('Button'))
  )
  const [changed, other] = [s.instance('Card'), s.instance('Card')].map((card) =>
    s.within(card, 'Button')
  )
  const label = s.within(changed, 'Label')
  s.graph.updateNode(label.id, { text: 'Own' })
  recordInstanceOverride(s.graph, label.id, ['text'])

  const sync = () => s.graph.syncInstances(s.id('Card'))
  const inCard = s.within(s.layer('Card'), 'Button', 'Label')
  s.graph.updateNode(inCard.id, { text: 'Edited', opacity: 0.5 })
  sync()
  expect(label).toMatchObject({ text: 'Own', opacity: 0.5 })
  expect(s.within(other, 'Label').text).toBe('Edited')
  expect(s.inside(changed.id)).toEqual(['Label'])

  deleteInstanceOverride(changed.instanceOverrides, changed.id, label.id, 'text')
  sync()
  expect(label.text).toBe('Edited')
})
