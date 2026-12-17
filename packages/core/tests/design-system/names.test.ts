import { describe, expect, test } from 'bun:test'

import { parseColor } from '@kalka/scene-graph/color'

import { colorNameText, nameColors } from '#core/design-system/names'

const hex = (value: string) => parseColor(value)

describe('naming an extracted palette', () => {
  test('lighter grays always get lower steps, whatever order they were used in', () => {
    // Most used first, as the extractor gives them: the order of use is not the order of lightness.
    // The two most used take the steps nearest them; #8a8a8a, lighter than #767676, then finds
    // only a darker step free.
    const grays = ['#969696', '#767676', '#8a8a8a', '#7b7b7b'].map(hex)
    const names = nameColors(grays).map(colorNameText)
    const byLightness = [0, 2, 3, 1].map((index) => names[index])
    const steps = byLightness.map((name) => Number(name?.split('/')[1]))
    expect(byLightness.every((name) => name?.startsWith('Gray/'))).toBe(true)
    expect(steps).toEqual(steps.toSorted((a, b) => a - b))
    expect(new Set(names).size).toBe(names.length)
  })
})
