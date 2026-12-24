import { expect, test } from 'bun:test'

import { guid } from '#fig-tests/helpers/guid'
import { RED, solidPaint } from '#fig-tests/helpers/records'

import { nodeChangeToProps } from '@kalka/fig/node-change'
import type { NodeChange } from '@kalka/kiwi/fig/codec'

// A layer inside an instance is read from the record of the layer that it shows.

test('a layer read for an instance has all but what ties it to the record', () => {
  const record: NodeChange = {
    guid: guid(1),
    type: 'FRAME',
    size: { x: 120, y: 40 },
    stackMode: 'HORIZONTAL',
    stackCounterSizing: 'RESIZE_TO_FIT_WITH_IMPLICIT_SIZE',
    fillPaints: [solidPaint({ ...RED })]
  }
  const { source: ownSource, ...own } = nodeChangeToProps(record, [])
  const { source, ...shown } = nodeChangeToProps(record, [], 'occurrence')
  expect(shown).toEqual(own)
  expect(source).toMatchObject({ id: null, fig: { layout: ownSource?.fig.layout } })
  expect(source?.fig.rawNodeFields).toEqual({})

  const [fill] = shown.fills ?? []
  fill.color.r = 0
  expect(own.fills?.[0].color).toEqual(RED)
  expect(record.fillPaints?.[0].color).toEqual(RED)
})

test('an instance has values for the properties of its component, but none of its own', () => {
  const id = guid(90)
  const properties = {
    componentPropDefs: [{ id, name: 'Label', type: 'TEXT', initialValue: { textValue: 'Save' } }],
    componentPropAssignments: [{ defID: id, value: { textValue: 'Send' } }]
  }
  expect(nodeChangeToProps({ type: 'INSTANCE', ...properties }, [], 'occurrence')).toMatchObject({
    componentPropertyDefinitions: [],
    componentPropertyAssignments: { '1:90': 'Send' }
  })
  const component = nodeChangeToProps({ type: 'SYMBOL', ...properties }, [])
  expect(component.componentPropertyDefinitions).toMatchObject([{ name: 'Label' }])
})
