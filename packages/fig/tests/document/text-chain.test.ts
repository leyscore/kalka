import { expect, test } from 'bun:test'

import { instanceOf, layer, openLayers, RED, solidPaint } from '#fig-tests/helpers/records'

test('text is the same in an instance, and in an instance of that instance', () => {
  const label = layer('TEXT', {
    name: 'Label',
    size: { x: 80, y: 20 },
    textData: { characters: 'Save' },
    fillPaints: [solidPaint(RED)]
  })
  const component = layer('SYMBOL', { size: { x: 200, y: 40 } }, [label])
  const placed = instanceOf(component)
  const copy = instanceOf(placed)
  const { at } = openLayers([component, placed, copy])
  for (const instance of [placed, copy])
    expect(at(instance, 'Label')).toMatchObject({
      text: 'Save',
      width: 80,
      fills: [{ color: RED }]
    })
})
