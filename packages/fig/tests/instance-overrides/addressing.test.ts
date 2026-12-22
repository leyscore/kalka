import { describe, expect, test } from 'bun:test'

import { expectPathError } from '#fig-tests/helpers/errors'
import { guid } from '#fig-tests/helpers/guid'
import { charactersOf, inside, shownBy, written } from '#fig-tests/helpers/occurrences'
import { documentOf, idOf, instanceOf, layer, override } from '#fig-tests/helpers/records'
import { interpretInstance } from '#fig/instance-overrides/interpret'

// Two instances of one component, side by side in another. A layer can go by a key of its own in
// the path of an override, in place of its id.
const KEY = guid(2, 8)
const label = layer('TEXT', { overrideKey: KEY, ...written('Default') })
const badge = layer('SYMBOL', {}, [label])
const [first, second] = [instanceOf(badge), instanceOf(badge)]
const pair = layer('SYMBOL', {}, [first, second])

const inSecond = (fields: object) => ({
  guidPath: { guids: [second.record.guid, KEY] },
  ...fields
})
const place = (...overrides: object[]) => instanceOf(pair, {}, overrides)

describe('an override by the path of a layer', () => {
  test('is for that layer in that instance, or for the instance itself', () => {
    const placed = place(inSecond(written('Changed')), override([pair], { opacity: 0.5 }))
    const shown = shownBy(placed, [badge, pair, placed])
    expect(shown.properties.opacity).toBe(0.5)
    expect(charactersOf(inside(shown, first, label))).toBe('Default')
    expect(charactersOf(inside(shown, second, label))).toBe('Changed')
  })

  test('is noted even when it says what the layer has already', () => {
    const placed = place(inSecond(written('Default')))
    const shown = shownBy(placed, [badge, pair, placed])
    const path = [second.record.guid, KEY]
    expect(shown.propertyClaims).toEqual([
      { declaredBy: idOf(placed), path, properties: written('Default') }
    ])
    expect(inside(shown, first).propertyClaims).toEqual([])
    const texts = [first, second].map((each) => charactersOf(inside(shown, each, label)))
    expect(texts).toEqual(['Default', 'Default'])
  })

  test('is not for a layer found further in', () => {
    const placed = place({ guidPath: { guids: [KEY] }, opacity: 0 })
    expectPathError(() => shownBy(placed, [badge, pair, placed]), 'missing-target')
  })

  test('is refused when two layers have the key', () => {
    const twin = layer('TEXT', { overrideKey: KEY })
    const twins = layer('SYMBOL', {}, [label, twin])
    const placed = instanceOf(twins, {}, [{ guidPath: { guids: [KEY] }, opacity: 0 }])
    expectPathError(() => shownBy(placed, [twins, placed]), 'ambiguous-target')
  })
})

test('what an instance shows can be edited without a trace anywhere else', () => {
  const placed = place(inSecond(written('Changed')))
  const records = documentOf([badge, pair, placed])
  const shown = interpretInstance(records, idOf(placed))
  const { textData } = inside(shown, first, label).properties
  if (!textData) throw new Error('The label has no text')
  textData.characters = 'Edited'
  expect(charactersOf(inside(shown, second, label))).toBe('Changed')
  const again = interpretInstance(records, idOf(placed))
  expect(charactersOf(inside(again, first, label))).toBe('Default')
})

test('an instance cannot be read without the component of one in it', () => {
  const placed = place()
  expect(() => shownBy(placed, [pair, placed])).toThrow(`Missing source node ${idOf(badge)}`)
})
