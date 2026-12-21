import { describe, expect, test } from 'bun:test'

import { createNumberChange } from '#vue/primitives/NumberField/change'

/** A field between 0 and 100 whose owner keeps the value, and writes down what it is told. */
function setup(initial: number | symbol, allowed = true) {
  const told: string[] = []
  let model = initial
  const change = createNumberChange({
    binding: undefined,
    model: () => model,
    read: () => ({
      value: typeof model === 'number' ? model : 0,
      mixed: typeof model === 'symbol'
    }),
    range: () => ({ min: 0, max: 100 }),
    allow: (source) => {
      told.push(`ask ${source}`)
      return allowed
    },
    update: (value) => {
      model = value
      told.push(`update ${value}`)
    },
    commit: (value, previous) => told.push(`commit ${value} from ${previous}`)
  })
  change.begin()
  return { change, told }
}

describe('a change of a number field', () => {
  test('asks once, keeps to the range, and commits one step from the value it started at', () => {
    const { change, told } = setup(20)
    for (const value of [30, 30, 400]) if (change.request('scrub')) change.set(value)
    change.commit()
    expect(told).toEqual(['ask scrub', 'update 30', 'update 100', 'commit 100 from 20'])
  })

  test('puts the first value back when it is cancelled', () => {
    const { change, told } = setup(20)
    change.request('edit')
    change.set(35)
    change.cancel()
    expect(told.slice(1)).toEqual(['update 35', 'update 20'])
  })

  test('tells nothing when nothing changed', () => {
    const { change, told } = setup(20)
    change.set(20)
    change.commit()
    change.cancel()
    expect(told).toEqual([])
  })

  test('asks again after a refusal', () => {
    const { change, told } = setup(20, false)
    expect(change.request('step')).toBe(false)
    expect(change.request('step')).toBe(false)
    change.cancel()
    expect(told).toEqual(['ask step', 'ask step'])
  })

  test('commits a mixed value even when it ends at the number it reads as', () => {
    const { change, told } = setup(Symbol('mixed'))
    change.set(0)
    change.commit()
    expect(told).toEqual(['update 0', 'commit 0 from 0'])
  })
})
