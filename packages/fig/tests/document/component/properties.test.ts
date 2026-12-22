import { expect, test } from 'bun:test'

import { propertyBinding } from '#fig-tests/helpers/component-props'
import { guid } from '#fig-tests/helpers/guid'
import {
  instanceOf,
  layer,
  openLayers,
  override,
  RED,
  solidPaint
} from '#fig-tests/helpers/records'

const PROPERTY = guid(1, 3)

test('an instance has the text that it gives to a property of its component', () => {
  const label = layer('TEXT', {
    name: 'Label',
    textData: { characters: 'Menu' },
    ...propertyBinding(PROPERTY, 'TEXT_DATA')
  })
  const text = { id: PROPERTY, name: 'label', type: 'TEXT', initialValue: { textValue: 'Menu' } }
  const item = layer('SYMBOL', { name: 'Item', componentPropDefs: [text] }, [label])
  const profile = { characters: 'Profile' }
  const placed = instanceOf(item, {
    componentPropAssignments: [
      {
        defID: PROPERTY,
        value: { textValue: profile },
        varValue: { value: { textDataValue: profile } }
      }
    ]
  })
  const { graph, at } = openLayers([item, placed])

  expect(at(item).componentPropertyDefinitions).toEqual([
    { id: '3:1', name: 'label', type: 'TEXT', defaultValue: 'Menu' }
  ])
  expect(at(label).text).toBe('Menu')
  expect(at(label).componentPropertyReferences).toEqual([{ propertyId: '3:1', field: 'TEXT' }])
  expect(at(placed).componentPropertyAssignments).toEqual({ '3:1': 'Profile' })
  expect(at(placed, 'Label').text).toBe('Profile')
  expect(graph.getInstances(at(item).id)).toEqual([at(placed)])
})

test('a property hides the layer tied to it, and not another of the same name', () => {
  const shown = { id: PROPERTY, name: 'Icon', type: 'BOOL', initialValue: { boolValue: true } }
  const control = layer('SYMBOL', { componentPropDefs: [shown] }, [
    layer('FRAME', { name: 'Icon', ...propertyBinding(PROPERTY, 'VISIBLE') }),
    layer('FRAME', { name: 'Icon' })
  ])
  const placed = instanceOf(control, {
    componentPropAssignments: [{ defID: PROPERTY, value: { boolValue: false } }]
  })
  const { graph, at } = openLayers([control, placed])
  const icons = graph.getChildren(at(placed).id)
  expect(icons.map(({ visible }) => visible)).toEqual([false, true])
})

test('an instance of an instance has the icon that this one swaps in', () => {
  const black = solidPaint({ r: 0, g: 0, b: 0, a: 1 })
  const outline = (name: string) =>
    layer('VECTOR', { name, strokePaints: [black], strokeWeight: 2 })
  const envelope = outline('envelope')
  const mail = layer('SYMBOL', { name: 'mail' }, [envelope])
  const user = layer(
    'SYMBOL',
    {
      name: 'user',
      size: { x: 16, y: 24 },
      minSize: { value: { x: 0, y: 24 } },
      stackMode: 'HORIZONTAL',
      stackHorizontalPadding: 3
    },
    [outline('person')]
  )
  const icon = instanceOf(mail, {
    name: 'icon',
    ...propertyBinding(PROPERTY, 'OVERRIDDEN_SYMBOL_ID')
  })
  const swap = {
    id: PROPERTY,
    name: 'icon',
    type: 'INSTANCE_SWAP',
    initialValue: { guidValue: mail.record.guid },
    preferredValues: { instanceSwapValues: [{ type: 'COMPONENT', key: 'user-key' }] }
  }
  const item = layer('SYMBOL', { componentPropDefs: [swap] }, [icon])
  const red = layer('ROUNDED_RECTANGLE', { styleType: 'FILL', fillPaints: [solidPaint(RED)] })
  const assigned = {
    defID: PROPERTY,
    value: { guidValue: user.record.guid },
    varValue: { value: { symbolIdValue: { guid: user.record.guid } } }
  }
  // It also changes the outline of the icon it had, which is not there any more.
  const swapped = instanceOf(item, { componentPropAssignments: [assigned] }, [
    override([icon, envelope], { styleIdForStrokeFill: { guid: red.record.guid } })
  ])
  const copy = instanceOf(swapped)
  const { graph, at } = openLayers([red, mail, user, item, swapped, copy])

  expect(at(item).componentPropertyDefinitions).toEqual([
    {
      id: '3:1',
      name: 'icon',
      type: 'INSTANCE_SWAP',
      defaultValue: at(mail).id,
      preferredValues: ['user-key']
    }
  ])
  expect(at(swapped).componentPropertyAssignments).toEqual({ '3:1': at(user).id })
  const [shown] = graph.getChildren(at(copy).id)
  expect(shown).toMatchObject({
    type: 'INSTANCE',
    name: 'user',
    layoutMode: 'HORIZONTAL',
    minHeight: 24,
    paddingLeft: 3,
    paddingRight: 0
  })
  const [person] = graph.getChildren(shown.id)
  expect(person.name).toBe('person')
  expect(person.strokes[0].color).toEqual(black.color)
})
