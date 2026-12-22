import { expect, test } from 'bun:test'

import { guid } from '#fig-tests/helpers/guid'
import { layer, openLayers } from '#fig-tests/helpers/records'

import type { NodeChange } from '@kalka/kiwi/fig/codec'

const AXIS = guid(10, 3)

const variant = (value: string, fields: NodeChange = {}) =>
  layer('SYMBOL', { name: value, variantPropSpecs: [{ propDefId: AXIS, value }], ...fields })

const property = (id: number, name: string, type: string, initialValue: object) => ({
  id: guid(id, 3),
  name,
  type,
  initialValue
})

// The set names the property. The variant only has its id, among properties of its own.
test('a variant has its value by the name that its set gives to the property', () => {
  const disabled = variant('Disabled', {
    componentPropDefs: [property(12, 'Icon', 'BOOL', { boolValue: true })]
  })
  const label = property(11, 'Label', 'TEXT', { textValue: 'Button' })
  const button = layer(
    'FRAME',
    {
      isStateGroup: true,
      componentPropDefs: [{ id: AXIS, name: 'State', type: 'VARIANT' }, label]
    },
    [disabled]
  )
  expect(openLayers([button]).at(disabled)).toMatchObject({
    componentPropertyValues: { State: 'Disabled' },
    variantPropSpecs: [{ propDefId: '3:10', value: 'Disabled' }]
  })
})

// So is the accordion of the shadcn/ui kit. Figma lists "Open" first there, though the layer of
// "Closed" comes before.
test('values saved without their property come in the order saved for them', () => {
  const values = ['Open', 'Closed']
  const accordion = layer(
    'FRAME',
    {
      isStateGroup: true,
      componentPropDefs: [{ id: AXIS, name: 'Data State', type: 'VARIANT' }],
      stateGroupPropertyValueOrders: [{ property: 'Data State', values }]
    },
    values.toReversed().map((value) => variant(value))
  )
  const [definition] = openLayers([accordion]).at(accordion).componentPropertyDefinitions
  expect(definition.variantOptions).toEqual(values)
})
