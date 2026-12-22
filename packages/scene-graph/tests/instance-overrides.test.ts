import { describe, expect, test } from 'bun:test'

import {
  clearInstanceOverrides,
  cloneInstanceOverrideState,
  createInstanceOverrideState,
  deleteInstanceOverride,
  deserializeInstanceOverrideState,
  getInstanceOverride,
  hasInstanceOverride,
  serializeInstanceOverrideState,
  setInstanceOverride
} from '../src/instance-overrides'

const CARD = 'card'

/** What a card changed on itself or in a layer, by `layer.field`. */
function changes(values: Record<string, unknown>, state = createInstanceOverrideState()) {
  for (const [key, value] of Object.entries(values)) {
    const [layer, field] = key.split('.')
    setInstanceOverride(state, CARD, layer, field, value)
  }
  return {
    state,
    has: (layer: string, field: string) => hasInstanceOverride(state, CARD, layer, field),
    get: (layer: string, field: string) => getInstanceOverride(state, CARD, layer, field)
  }
}

describe('the changes of an instance', () => {
  test('are kept for itself and for each layer in it', () => {
    const { has, get } = changes({ 'card.visible': false, 'label.text': 'Own' })
    expect([get(CARD, 'visible'), get('label', 'text')]).toEqual([false, 'Own'])
    expect([has('label', 'text'), has('label', 'visible')]).toEqual([true, false])
  })

  test('can be to no value at all, also after being saved as JSON', () => {
    const state = createInstanceOverrideState()
    state.self.set('opacity', undefined)
    state.descendants.set('label', new Map([['visible', undefined]]))
    // eslint-disable-next-line unicorn/prefer-structured-clone -- JSON drops what is undefined.
    const saved: unknown = JSON.parse(JSON.stringify(serializeInstanceOverrideState(state)))
    for (const each of [state, deserializeInstanceOverrideState(saved)]) {
      const { has, get } = changes({}, each)
      expect([has(CARD, 'opacity'), has('label', 'visible')]).toEqual([true, true])
      expect([get(CARD, 'opacity'), get('label', 'visible')]).toEqual([undefined, undefined])
    }
  })

  test('are none when they were saved wrong', () => {
    const read = deserializeInstanceOverrideState({ self: [null], descendants: [] })
    expect(read).toEqual(createInstanceOverrideState())
  })

  test('leave nothing for a layer once its last one is dropped', () => {
    const { state } = changes({ 'label.text': 'Own' })
    expect(deleteInstanceOverride(state, CARD, 'label', 'text')).toBe(true)
    expect(state).toEqual(createInstanceOverrideState())
  })

  test('are copied, and can all be dropped, without the copy changing', () => {
    const { state, get } = changes({ 'label.text': 'Own' })
    const copy = changes({ 'label.text': 'Other' }, cloneInstanceOverrideState(state))
    expect(get('label', 'text')).toBe('Own')
    clearInstanceOverrides(state)
    expect(state).toEqual(createInstanceOverrideState())
    expect(copy.get('label', 'text')).toBe('Other')
  })
})
