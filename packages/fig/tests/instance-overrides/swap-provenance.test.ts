import { describe, expect, test } from 'bun:test'

import { expectPathError } from '#fig-tests/helpers/errors'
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
import type { Layer } from '#fig-tests/helpers/records'
import { resolveOccurrencePath } from '#fig/instance-overrides/interpret'
import type { InstanceOccurrence } from '#fig/instance-overrides/occurrence/types'

/** Every change noted for an instance has to be for a layer that it shows. */
function expectClaimsToBeFound(shown: InstanceOccurrence) {
  for (const { path } of shown.propertyClaims)
    expect(() => resolveOccurrencePath(shown, path)).not.toThrow()
}

describe('a component swapped in', () => {
  const text = layer('TEXT', written('Original'))
  const original = layer('SYMBOL', { name: 'Original' }, [text])

  test('has its properties set, then what the instance changes on it and in it', () => {
    const title: Property = { id: guid(90, 3), type: 'TEXT', initialValue: { textValue: 'Title' } }
    const heading = layer('TEXT', { ...written('Title'), ...tiedTo(title) })
    const banner = layer('SYMBOL', { opacity: 1, ...define(title) }, [heading])
    const slot = instanceOf(original)
    const card = layer('SYMBOL', {}, [slot])
    const placed = instanceOf(card, {}, [
      override([slot], {
        ...swappedFor(banner),
        ...assign([title, { textValue: 'Assigned' }]),
        opacity: 0.4
      }),
      override([slot, heading], written('Written'))
    ])
    const shown = shownBy(placed, [original, banner, card, placed])

    expect(inside(shown, slot).mainComponentId).toBe(idOf(banner))
    expect(inside(shown, slot).properties.opacity).toBe(0.4)
    const inBanner = inside(shown, slot, heading)
    expect(charactersOf(inBanner)).toBe('Written')
    expect(inBanner.bindingClaims).toEqual([
      { definitionId: title.id, field: 'textData', origin: 'assignment' }
    ])
    const claim = (path: Layer[], properties: Record<string, unknown>) => ({
      declaredBy: idOf(placed),
      path: path.map(({ record }) => record.guid),
      properties
    })
    expect(shown.propertyClaims).toEqual([
      claim([slot], { opacity: 0.4 }),
      claim([slot, heading], written('Written'))
    ])
    expectClaimsToBeFound(shown)
  })

  // Seen in Figma with its `swapComponent`. An instance that was renamed keeps its name.
  test('gives its name to an instance that has none', () => {
    const replacement = layer('SYMBOL', { name: 'Replacement' })
    const slot = instanceOf(original, { name: undefined })
    const card = layer('SYMBOL', {}, [slot])
    const placed = instanceOf(card, {}, [override([slot], swappedFor(replacement))])
    const shown = shownBy(placed, [original, replacement, card, placed])
    expect(inside(shown, slot).properties.name).toBe('Replacement')
  })

  test('loses what was changed in the one that it replaces', () => {
    const other = layer('TEXT', written('Replacement'))
    const replacement = layer('SYMBOL', {}, [other])
    const slot = instanceOf(original)
    const card = layer('SYMBOL', {}, [slot])
    const edited = instanceOf(card, {}, [override([slot, text], written('Edited'))])
    const swapped = instanceOf(edited, {}, [override([slot], swappedFor(replacement))])
    const layers = [original, replacement, card, edited, swapped]

    const shown = shownBy(swapped, layers)
    expect(charactersOf(inside(shown, slot, other))).toBe('Replacement')
    expect(shown.propertyClaims).toEqual([])
    expectClaimsToBeFound(shown)
    expect(shownBy(edited, layers).propertyClaims).toHaveLength(1)
  })
})

// So are the lists of the Material 3 kit: an item has its checkbox swapped, and the list is then
// placed with this item swapped for a variant that has no checkbox.
describe('a swap in a component that is itself swapped for another', () => {
  function drawList(swapIn: (checkbox: Layer) => Layer) {
    const [checkbox, toggle] = [layer('SYMBOL'), layer('SYMBOL')]
    const trailing = instanceOf(checkbox)
    const label = layer('TEXT', written('Plain'))
    const withCheckbox = layer('SYMBOL', {}, [layer('FRAME', {}, [trailing])])
    const plain = layer('SYMBOL', {}, [label])
    const item = instanceOf(withCheckbox, {}, [override([swapIn(trailing)], swappedFor(toggle))])
    const list = layer('SYMBOL', {}, [item])
    const placed = instanceOf(list, {}, [override([item], swappedFor(plain))])
    const layers = [checkbox, toggle, withCheckbox, plain, list, placed]
    return { toggle, plain, label, item, placed, layers }
  }

  test('is gone with that component, and stays where it is not swapped', () => {
    const { toggle, plain, label, item, placed, layers } = drawList((trailing) => trailing)
    const swapped = inside(shownBy(placed, layers), item)
    expect(swapped.mainComponentId).toBe(idOf(plain))
    expect(charactersOf(inside(swapped, label))).toBe('Plain')
    const [frame] = shownBy(item, layers).children
    expect(frame.children[0].mainComponentId).toBe(idOf(toggle))
  })

  test('is an error all the same when it was never for a layer of that component', () => {
    const { placed, layers } = drawList(() => layer('INSTANCE'))
    expectPathError(() => shownBy(placed, layers), 'missing-target')
  })
})
