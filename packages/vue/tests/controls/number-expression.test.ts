import { describe, expect, test } from 'bun:test'

import {
  clampNumberValue,
  evaluateNumberExpression,
  normalizeNumberValue,
  stepNumberValue
} from '#vue/controls/number-expression'

describe('what is typed in a number field that holds 20, of 240 at most', () => {
  const typed = (text: string) => evaluateNumberExpression(text, { current: 20, max: 240 })

  test.each<[string, number]>([
    ['42', 42],
    ['12.5', 12.5],
    ['12,5', 12.5],
    [',5', 0.5],
    ['12*8+4', 100],
    ['(12 + 8) * 4', 80],
    ['1e3 / 4', 250],
    ['20-4', 16],
    ['(-4)', -4],
    ['2 * -(3 + 1)', -8],
    // As in Figma, a minus in front is a negative number and not a subtraction.
    ['-4', -4],
    ['-12+2', -10]
  ])('%s is a number', (text, value) => {
    expect(typed(text)).toEqual({ ok: true, value, kind: 'absolute' })
  })

  test.each<[string, number]>([
    ['+10', 30],
    ['*2', 40],
    ['*1,5', 30],
    ['/4', 5]
  ])('%s changes the number', (text, value) => {
    expect(typed(text)).toEqual({ ok: true, value, kind: 'relative' })
  })

  test.each<[string, number]>([
    ['50%', 120],
    ['(25 + 25)%', 120]
  ])('%s is a part of the maximum', (text, value) => {
    expect(typed(text)).toEqual({ ok: true, value, kind: 'percent' })
  })

  test.each([
    [' ', 'empty'],
    ['12 +', 'syntax'],
    ['1 / 0', 'non-finite'],
    ['sqrt(9)', 'syntax'],
    ['constructor', 'syntax'],
    ['Object.assign(1)', 'syntax'],
    ['__proto__.polluted', 'syntax'],
    ['x = 2', 'syntax'],
    ['[1, 2]', 'syntax'],
    ['1; 2', 'syntax'],
    ['2 ** 4', 'syntax']
  ] as const)('“%s” is refused: %s', (text, error) => {
    expect(typed(text)).toEqual({ ok: false, error })
  })
})

test('a part needs a maximum, and a change needs one number to change', () => {
  expect(evaluateNumberExpression('50%', { current: 20 })).toEqual({
    ok: false,
    error: 'percent-requires-finite-max'
  })
  const mixed = { current: 0, mixed: true }
  expect(evaluateNumberExpression('+10', mixed)).toEqual({
    ok: false,
    error: 'relative-requires-value'
  })
  expect(evaluateNumberExpression('42', mixed)).toMatchObject({ value: 42 })
})

test('a number stays between its limits, if it has any', () => {
  expect(clampNumberValue(12, 0, 10)).toBe(10)
  expect(clampNumberValue(-2, 0)).toBe(0)
  expect(clampNumberValue(4, -Infinity, 10)).toBe(4)
})

test('a sum is shown without the noise of its decimals', () => {
  expect(normalizeNumberValue(0.1 + 0.2)).toBe(0.3)
})

test('an arrow key adds a step: ten with Shift, a tenth with Alt, one with both', () => {
  const up = (keys: { shiftKey?: boolean; altKey?: boolean }) => stepNumberValue(10, 1, 2, keys)
  expect(up({})).toBe(12)
  expect(up({ shiftKey: true })).toBe(30)
  expect(up({ altKey: true })).toBe(10.2)
  expect(up({ shiftKey: true, altKey: true })).toBe(12)
  expect(stepNumberValue(10, -1, 2, { shiftKey: true })).toBe(-10)
  expect(stepNumberValue(9, 1, 2, {}, 0, 10)).toBe(10)
})
