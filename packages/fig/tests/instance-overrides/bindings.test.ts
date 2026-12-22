import { describe, expect, test } from 'bun:test'

import { guid } from '#fig-tests/helpers/guid'
import {
  assign,
  charactersOf,
  define,
  inside,
  shownBy,
  swappedFor,
  tiedTo,
  written,
  type Property
} from '#fig-tests/helpers/occurrences'
import { documentOf, idOf, instanceOf, layer, override } from '#fig-tests/helpers/records'
import { interpretInstance } from '#fig/instance-overrides/interpret'

const star = layer('SYMBOL', { name: 'Star' }, [layer('RECTANGLE')])
const heart = layer('SYMBOL', { name: 'Heart' }, [layer('ELLIPSE')])
const to = (component: typeof star) => ({ guidValue: component.record.guid })

const SHOWN: Property = { id: guid(90, 3), type: 'BOOL', initialValue: { boolValue: true } }
const LABEL: Property = { id: guid(91, 3), type: 'TEXT', initialValue: { textValue: 'Default' } }
const ICON: Property = { id: guid(92, 3), type: 'INSTANCE_SWAP', initialValue: to(star) }

// A button with a label and an icon, which is there twice in a pair of buttons. The second one has
// values of its own for all the properties.
const label = layer('TEXT', tiedTo(SHOWN, LABEL))
const icon = instanceOf(star, tiedTo(ICON))
const row = layer('FRAME', {}, [label, icon])
const button = layer('SYMBOL', define(SHOWN, LABEL, ICON), [row])
const first = instanceOf(button)
const second = instanceOf(
  button,
  assign([SHOWN, { boolValue: false }], [LABEL, { textValue: 'Second' }], [ICON, to(heart)])
)
const pair = layer('SYMBOL', {}, [first, second])
const parts = [star, heart, button, pair]

const labelText = (text: string) => assign([LABEL, { textValue: text }])

describe('the properties of an instance in a component', () => {
  test('are those of this instance, and not of the one beside it', () => {
    const placed = instanceOf(pair)
    const records = documentOf([...parts, placed])
    const asRead = structuredClone(records)
    const shown = interpretInstance(records, idOf(placed))

    expect(inside(shown, first, row, label).properties.visible).toBe(true)
    expect(charactersOf(inside(shown, first, row, label))).toBe('Default')
    expect(inside(shown, first, row, icon).mainComponentId).toBe(idOf(star))

    expect(inside(shown, second, row, label).properties.visible).toBe(false)
    expect(charactersOf(inside(shown, second, row, label))).toBe('Second')
    const swapped = inside(shown, second, row, icon)
    expect(swapped.mainComponentId).toBe(idOf(heart))
    expect(swapped.children.map(({ properties }) => properties.type)).toEqual(['ELLIPSE'])
    expect(records).toEqual(asRead)
  })

  test('can be set from the instance around it', () => {
    const values = assign(
      [SHOWN, { boolValue: true }],
      [LABEL, { textValue: 'From outside' }],
      [ICON, to(star)]
    )
    const placed = instanceOf(pair, {}, [override([second], values)])
    const shown = shownBy(placed, [...parts, placed])
    expect(charactersOf(inside(shown, first, row, label))).toBe('Default')
    expect(charactersOf(inside(shown, second, row, label))).toBe('From outside')
    expect(inside(shown, second, row, label).properties.visible).toBe(true)
    expect(inside(shown, second, row, icon).mainComponentId).toBe(idOf(star))
  })

  test('are set one by one, by the last that speaks of each', () => {
    const placed = instanceOf(pair, {}, [
      override([second], assign([SHOWN, { boolValue: true }], [LABEL, { textValue: 'Early' }])),
      override([second], labelText('Late'))
    ])
    const shown = shownBy(placed, [...parts, placed])
    expect(charactersOf(inside(shown, second, row, label))).toBe('Late')
    expect(inside(shown, second, row, label).properties.visible).toBe(true)
    expect(inside(shown, second, row, icon).mainComponentId).toBe(idOf(heart))
  })

  test('can be set by an override of the instance itself, by the id of its component', () => {
    const own = instanceOf(
      button,
      assign([SHOWN, { boolValue: false }], [LABEL, { textValue: 'Before' }]),
      [override([button], labelText('Own'))]
    )
    const shown = shownBy(own, [...parts, own])
    expect(charactersOf(inside(shown, row, label))).toBe('Own')
    expect(inside(shown, row, label).properties.visible).toBe(false)
  })

  test('are those of the component swapped in, and what is changed in it comes over that', () => {
    const title: Property = { id: guid(93, 3), type: 'TEXT', initialValue: { textValue: 'Title' } }
    const heading = layer('TEXT', tiedTo(title))
    const banner = layer('SYMBOL', define(title), [heading])
    // In an order that would not work if it was followed.
    const placed = instanceOf(pair, {}, [
      override([second, heading], { fontSize: 24 }),
      override([second], swappedFor(banner)),
      override([second], assign([title, { textValue: 'Welcome' }]))
    ])
    const shown = shownBy(placed, [...parts, banner, placed])
    expect(inside(shown, second).mainComponentId).toBe(idOf(banner))
    expect(charactersOf(inside(shown, second, heading))).toBe('Welcome')
    expect(inside(shown, second, heading).properties.fontSize).toBe(24)
    expect(charactersOf(inside(shown, first, row, label))).toBe('Default')
  })
})

// A pair in a panel changes its second button, and an instance of the panel changes it again.
describe('what an instance changes in a button that was changed before', () => {
  function draw(before: object[], outside: (middle: ReturnType<typeof layer>) => object[]) {
    const middle = instanceOf(pair, {}, before)
    const panel = layer('SYMBOL', {}, [middle])
    const outer = instanceOf(panel, {}, outside(middle))
    const records = documentOf([...parts, panel, outer])
    const shown = interpretInstance(records, idOf(outer))
    return { middle, records, shown, last: inside(shown, middle, second, row, label) }
  }
  const onLabel = (fields: object) => override([second, label], fields)
  const relabel = (middle: ReturnType<typeof layer>) => [
    override([middle, second], labelText('Outside'))
  ]
  const path = [second, label].map(({ record }) => record.guid)

  test('is over a text written on the label, whose other changes stay', () => {
    const drawn = draw([onLabel({ ...written('Written'), opacity: 0.4 })], relabel)
    const { middle, records, shown, last } = drawn
    expect(charactersOf(last)).toBe('Outside')
    expect(last.properties.opacity).toBe(0.4)
    expect(inside(shown, middle).propertyClaims).toEqual([
      { declaredBy: idOf(middle), path, properties: { opacity: 0.4 } }
    ])
    const [claim] = interpretInstance(records, idOf(middle)).propertyClaims
    expect(claim.properties.textData).toEqual({ characters: 'Written' })
  })

  test('is over a layer that was hidden, but says nothing of the component in it', () => {
    // The icon has a property of the same id as the button, for a layer of its own.
    const dot = layer('RECTANGLE', tiedTo(SHOWN))
    const badge = layer('SYMBOL', define({ ...SHOWN, initialValue: { boolValue: false } }), [dot])
    const mark = instanceOf(badge, tiedTo(SHOWN))
    const chip = layer('SYMBOL', define(SHOWN), [mark])
    const inChip = instanceOf(chip, assign([SHOWN, { boolValue: false }]))
    const group = layer('SYMBOL', {}, [inChip])
    const middle = instanceOf(group, {}, [override([inChip, mark], { visible: false })])
    const panel = layer('SYMBOL', {}, [middle])
    const outer = instanceOf(panel, {}, [
      override([middle, inChip], assign([SHOWN, { boolValue: true }]))
    ])
    const shown = shownBy(outer, [badge, chip, group, panel, outer])
    expect(inside(shown, middle, inChip, mark).properties.visible).toBe(true)
    expect(inside(shown, middle, inChip, mark, dot).properties.visible).toBe(false)
  })

  test('leaves what was changed on the label, until it changes that as well', () => {
    const before = [onLabel({ opacity: 0.4 })]
    const { middle, shown, last } = draw(before, relabel)
    expect(charactersOf(last)).toBe('Outside')
    expect(last.properties.opacity).toBe(0.4)
    expect(inside(shown, middle).propertyClaims).toEqual([
      { declaredBy: idOf(middle), path, properties: { opacity: 0.4 } }
    ])

    const again = draw(before, (around) => [
      ...relabel(around),
      override([around, second, label], { opacity: 0.8 })
    ])
    expect(again.last.properties.opacity).toBe(0.8)
  })

  test('leaves the properties that it does not set', () => {
    const { last } = draw([override([second], assign([SHOWN, { boolValue: true }]))], relabel)
    expect(charactersOf(last)).toBe('Outside')
    expect(last.properties.visible).toBe(true)
  })

  test('comes field by field, and is nowhere else, whatever is done to it after', () => {
    const { middle, records, shown, last } = draw(
      [onLabel({ opacity: 0.4, fontSize: 18 }), onLabel({ opacity: 0.6, ...written('Written') })],
      relabel
    )
    const asRead = structuredClone(records)
    expect(last.properties).toMatchObject({ opacity: 0.6, fontSize: 18, ...written('Outside') })
    const { propertyClaims } = inside(shown, middle)
    expect(propertyClaims.map(({ properties }) => properties)).toEqual([
      { opacity: 0.4, fontSize: 18 },
      { opacity: 0.6 }
    ])
    expect(charactersOf(inside(shown, middle, first, row, label))).toBe('Default')

    Object.assign(last.properties, written('Spoiled'))
    propertyClaims[0].properties.fontSize = 99
    const alone = interpretInstance(records, idOf(middle))
    expect(inside(alone, second, row, label).properties).toMatchObject({
      opacity: 0.6,
      fontSize: 18,
      ...written('Written')
    })
    expect(records).toEqual(asRead)
  })
})
