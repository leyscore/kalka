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
import { idOf, instanceOf, layer, override } from '#fig-tests/helpers/records'

import type { NodeChange } from '@kalka/kiwi/fig/codec'

const SWAP_ID = guid(80, 3)

// A component can have a key besides its id, and an override with that key alone is for the
// instance itself.
describe('an override by the key of the component', () => {
  const KEY = guid(90, 3)
  const byKey = (fields: object) => ({ guidPath: { guids: [KEY] }, ...fields })

  test('sets the properties of the instance', () => {
    const title: Property = { id: guid(81, 3), type: 'TEXT', initialValue: { textValue: 'Title' } }
    const label = layer('TEXT', tiedTo(title))
    const component = layer('SYMBOL', { overrideKey: KEY, ...define(title) }, [label])
    const values = byKey(assign([title, { textValue: 'Assigned' }]))
    const placed = instanceOf(component, {}, [values])
    expect(charactersOf(inside(shownBy(placed, [component, placed]), label))).toBe('Assigned')
  })

  test('swaps the component of the instance', () => {
    const component = layer('SYMBOL', { overrideKey: KEY })
    const label = layer('TEXT', written('New'))
    const replacement = layer('SYMBOL', { overrideKey: guid(91, 3) }, [label])
    const placed = instanceOf(component, {}, [byKey(swappedFor(replacement))])
    const shown = shownBy(placed, [component, replacement, placed])
    expect(shown.mainComponentId).toBe(idOf(replacement))
    expect(charactersOf(inside(shown, label))).toBe('New')
  })

  test('changes how the instance looks, but not the size that it was placed at', () => {
    const [full, half] = [
      { x: 100, y: 40 },
      { x: 50, y: 20 }
    ]
    const component = layer('SYMBOL', { overrideKey: KEY, size: full })
    const symbolData = {
      symbolID: component.record.guid,
      uniformScaleFactor: 0.5,
      symbolOverrides: [byKey({ size: full, opacity: 0.4 })]
    }
    const placed = layer('INSTANCE', {
      size: half,
      symbolData: symbolData as NodeChange['symbolData']
    })
    const { properties } = shownBy(placed, [component, placed])
    expect(properties.opacity).toBe(0.4)
    expect(properties.size).toEqual(half)
  })

  test('is still for the instance once a property has swapped that component', () => {
    const star = layer('SYMBOL', { overrideKey: KEY })
    const heart = layer('SYMBOL', { overrideKey: guid(91, 3) })
    const icon: Property = {
      id: SWAP_ID,
      type: 'INSTANCE_SWAP',
      initialValue: { guidValue: star.record.guid }
    }
    const shape = instanceOf(star, tiedTo(icon), [byKey({ opacity: 0.4 })])
    const button = layer('SYMBOL', define(icon), [shape])
    const placed = instanceOf(button, assign([icon, { guidValue: heart.record.guid }]))
    const swapped = inside(shownBy(placed, [star, heart, button, placed]), shape)
    expect(swapped.mainComponentId).toBe(idOf(heart))
    expect(swapped.properties.opacity).toBe(0.4)
    expect(swapped.propertyClaims.map(({ path }) => path)).toEqual([[KEY]])
  })
})

test('an instance that is swapped is still tied to the properties of what it is in', () => {
  const [star, heart] = [layer('SYMBOL'), layer('SYMBOL')]
  const refs = tiedTo({ id: SWAP_ID, type: 'BOOL', initialValue: {} })
  const icon = instanceOf(star, refs)
  const button = layer('SYMBOL', {}, [icon])
  const placed = instanceOf(button, {}, [override([icon], swappedFor(heart))])
  const { mainComponentId, properties } = inside(
    shownBy(placed, [star, heart, button, placed]),
    icon
  )
  expect(mainComponentId).toBe(idOf(heart))
  expect(properties).toMatchObject(refs)
  expect(properties.componentPropRefs).not.toBe(refs.componentPropRefs)
})
