import { expect, test } from 'bun:test'

import { propertyBinding } from '#fig-tests/helpers/component-props'
import { guid } from '#fig-tests/helpers/guid'
import { documentOf, idOf, instanceOf, layer } from '#fig-tests/helpers/records'
import { createDocumentReader } from '#fig/document/read'

// A variant only says which property of its component set each of its own stands for.
test('a property of a variant is what its component set says, under the id it has there', () => {
  const [ofSet, ofVariant] = [guid(10, 3), guid(11, 3)]
  const star = layer('SYMBOL', { name: 'Star' })
  const heart = layer('SYMBOL', { name: 'Heart' })
  const swap = {
    name: 'Icon',
    type: 'INSTANCE_SWAP',
    initialValue: { guidValue: star.record.guid }
  }
  const own = { id: ofVariant, parentPropDefId: ofSet }
  const icon = instanceOf(star, propertyBinding(ofVariant, 'OVERRIDDEN_SYMBOL_ID'))
  const variant = layer('SYMBOL', { componentPropDefs: [own] }, [icon])
  const set = { isStateGroup: true, componentPropDefs: [{ id: ofSet, ...swap }] }
  const placed = instanceOf(variant, {
    componentPropAssignments: [{ defID: ofVariant, value: { guidValue: heart.record.guid } }]
  })
  const page = layer('CANVAS', {}, [placed])
  const records = documentOf([star, heart, layer('FRAME', set, [variant]), page])
  const asRead = structuredClone(records)

  const reader = createDocumentReader(records)
  const { properties, children } = reader.readComponent(idOf(variant))
  expect(properties.componentPropDefs).toEqual([{ ...own, ...swap }])
  expect(children[0].mainComponentId).toBe(idOf(star))
  const [shown] = reader.readPage(idOf(page)).children
  expect(shown.children[0].mainComponentId).toBe(idOf(heart))
  expect(records).toEqual(asRead)
})
