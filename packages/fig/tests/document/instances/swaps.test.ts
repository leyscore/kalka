import { describe, expect, test } from 'bun:test'

import {
  BLUE,
  idOf,
  instanceOf,
  layer,
  openLayers,
  override,
  solidPaint,
  type Layer
} from '#fig-tests/helpers/records'

/** Two icons and a button that shows the first. */
function library(use: { name?: string; overrides?: (moon: Layer) => object[] } = {}) {
  const sun = layer('SYMBOL', { name: 'Sun' }, [layer('VECTOR', { name: 'Rays' })])
  const moon = layer('SYMBOL', { name: 'Moon' }, [layer('VECTOR', { name: 'Crescent' })])
  const icon = instanceOf(
    sun,
    { name: use.name ?? 'Sun' },
    use.name ? [override([sun], { name: use.name })] : []
  )
  const button = layer('SYMBOL', { name: 'Button' }, [icon])
  const internal = layer('CANVAS', { name: 'Library', internalOnly: true }, [sun, moon, button])
  const toMoon = (...path: Layer[]) =>
    override([...path, icon], { overriddenSymbolID: moon.record.guid })
  return { sun, moon, icon, button, internal, toMoon }
}

describe('an instance swapped inside another', () => {
  test('takes the name and the layers of the component it now shows', () => {
    const { internal, button, toMoon } = library()
    const swapped = instanceOf(button, {}, [toMoon()])
    const untouched = instanceOf(button)
    const { at, namesIn } = openLayers([internal, swapped, untouched])

    expect(at(swapped, 'Moon').type).toBe('INSTANCE')
    expect(namesIn(at(swapped, 'Moon'))).toEqual(['Crescent'])
    expect(namesIn(at(untouched, 'Sun'))).toEqual(['Rays'])
  })

  test('keeps a name someone gave it', () => {
    const { internal, button, toMoon } = library({ name: 'Theme' })
    const swapped = instanceOf(button, {}, [toMoon()])
    const { at, namesIn } = openLayers([internal, swapped])

    expect(namesIn(at(swapped, 'Theme'))).toEqual(['Crescent'])
  })

  test('is found through the instances around it', () => {
    const { internal, button, toMoon } = library()
    const inBar = instanceOf(button, { name: 'In bar' })
    const bar = layer('SYMBOL', { name: 'Bar' }, [inBar])
    const swapped = instanceOf(bar, {}, [toMoon(inBar)])
    const { at, namesIn } = openLayers([internal, bar, swapped])

    expect(namesIn(at(swapped, 'In bar', 'Moon'))).toEqual(['Crescent'])
  })

  test('stays swapped in the instances made from it', () => {
    const { moon, internal, button, toMoon } = library()
    const dark = instanceOf(button, { name: 'Dark button' }, [toMoon()])
    const copy = instanceOf(dark, { name: 'Copy' })
    const panel = layer('SYMBOL', { name: 'Panel' }, [copy])
    const shown = instanceOf(panel)
    const { at, namesIn } = openLayers([internal, dark, panel, shown])

    const swapped = at(shown, 'Copy', 'Moon')
    expect(namesIn(swapped)).toEqual(['Crescent'])
    // Each layer is a copy of the component's, so that it follows its changes.
    expect(swapped.componentId).toBe(at(moon).id)
    expect(at(shown, 'Copy', 'Moon', 'Crescent').componentId).toBe(at(moon, 'Crescent').id)
  })

  test('takes the look of its new component, and changes made inside it since', () => {
    const { sun, internal } = library()
    const swirl = layer('VECTOR', { name: 'Swirl' })
    const caption = layer('TEXT', { name: 'Caption', textData: { characters: 'Wind' } })
    const wind = layer(
      'SYMBOL',
      { name: 'Wind', size: { x: 40, y: 40 }, cornerRadius: 12, frameMaskDisabled: false },
      [swirl, layer('VECTOR', { name: 'Gust' }), caption]
    )
    const small = { size: { x: 24, y: 24 }, name: 'icon' }
    const [first, second] = [
      instanceOf(sun, small),
      instanceOf(sun, small, [override([sun], { name: 'icon' })])
    ]
    const button = layer('SYMBOL', { name: 'Two icons' }, [
      layer('FRAME', { name: 'left' }, [first]),
      layer('FRAME', { name: 'right' }, [second])
    ])
    const color = { value: { alias: { guid: { sessionID: 2, localID: 5 } } } }
    const inBar = instanceOf(button, { name: 'In bar' }, [
      override([second], { overriddenSymbolID: wind.record.guid }),
      override([second, swirl], { fillPaints: [solidPaint(BLUE, { colorVar: color })] }),
      override([second, caption], { textData: { characters: 'Storm' } })
    ])
    const bar = layer('SYMBOL', { name: 'Bar' }, [inBar])
    const shown = instanceOf(bar)
    const { at, namesIn } = openLayers([internal, wind, button, bar, shown])

    expect(namesIn(at(shown, 'In bar'))).toEqual(['left', 'right'])
    expect(namesIn(at(shown, 'In bar', 'left', 'icon'))).toEqual(['Rays'])
    const icon = at(shown, 'In bar', 'right', 'icon')
    expect(icon).toMatchObject({ width: 24, height: 24, cornerRadius: 12, clipsContent: true })
    expect(namesIn(icon)).toEqual(['Swirl', 'Gust', 'Caption'])
    expect(at(shown, 'In bar', 'right', 'icon', 'Swirl').boundVariables).toMatchObject({
      'fills/0/color': '2:5'
    })
    expect(at(shown, 'In bar', 'right', 'icon', 'Caption').text).toBe('Storm')
  })

  test('is named after the set when it now shows a variant, and keeps its own size', () => {
    const { sun, internal } = library()
    const variant = layer('SYMBOL', { name: 'Kind=Photo' })
    const kind = { name: 'Kind', type: 'VARIANT', initialValue: { textValue: 'Photo' } }
    const set = layer(
      'FRAME',
      {
        name: 'Avatar',
        isStateGroup: true,
        componentPropDefs: [{ id: { sessionID: 2, localID: 1 }, ...kind }]
      },
      [variant]
    )
    const swapped = instanceOf(sun, { name: 'Sun', size: { x: 50, y: 60 } }, [
      override([sun], { overriddenSymbolID: variant.record.guid, size: { x: 200, y: 200 } })
    ])
    const { at } = openLayers([internal, set, swapped])

    expect(at(swapped)).toMatchObject({ name: 'Avatar', width: 50, height: 60 })
  })
})

test('text changed in an instance shows in the instances of what holds it', () => {
  const label = layer('TEXT', { name: 'Label', textData: { characters: 'Save' } })
  const button = layer('SYMBOL', { name: 'Button' }, [label])
  const use = instanceOf(button, { name: 'Use' }, [
    override([label], { textData: { characters: 'Send' } })
  ])
  const form = layer('SYMBOL', { name: 'Form' }, [use])
  const shown = instanceOf(form)
  const { at } = openLayers([button, form, shown])

  expect(at(shown).type).toBe('INSTANCE')
  expect(at(shown, 'Use', 'Label').text).toBe('Send')
  expect(at(button, 'Label').text).toBe('Save')
})

test("an instance's own strokes stay when its component is synced", () => {
  const button = layer('SYMBOL', { strokePaints: [solidPaint(BLUE)] })
  const own = solidPaint({ r: 1, g: 0.5, b: 0, a: 1 }, { opacity: 0.4 })
  const shown = instanceOf(button, { strokePaints: [own] })
  const { at } = openLayers([button, shown])

  expect(at(shown).strokes).toMatchObject([{ color: own.color, opacity: 0.4 }])
})

test('layers someone removed are left out', () => {
  const gone = layer('RECTANGLE', { name: 'Gone', phase: 'REMOVED' })
  const { graph, namesIn } = openLayers([
    layer('RECTANGLE', { name: 'Kept', phase: 'CREATED' }),
    gone
  ])

  expect(namesIn(graph.getPages()[0])).toEqual(['Kept'])
})

test('a boolean operation keeps its operands in order', () => {
  const cut = layer('BOOLEAN_OPERATION', { booleanOperation: 'INTERSECT' }, [
    layer('RECTANGLE'),
    layer('ELLIPSE')
  ])
  const { graph, at } = openLayers([cut])

  expect(at(cut)).toMatchObject({ type: 'BOOLEAN_OPERATION', booleanOperation: 'INTERSECT' })
  expect(graph.getChildren(at(cut).id).map(({ type }) => type)).toEqual(['RECTANGLE', 'ELLIPSE'])
  expect(at(cut).source.id).toBe(idOf(cut))
})
