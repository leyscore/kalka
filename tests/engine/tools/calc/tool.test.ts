import { describe, expect, test } from 'bun:test'

import { CALC_FUNCTIONS } from '@kalka/core/tools/calc/expression'

import { getTool } from '#tests/helpers/tools'
import { Workbench } from '#tests/helpers/workbench'

const calc = (expr: string) => new Workbench().run('calc', { expr })

describe('calc', () => {
  test.each([
    ['844 - 56 - 96 - 82', 610],
    ['2 ** 10', 1024]
  ])('answers one expression with its result: %s', (expr, result) => {
    expect(calc(expr)).toEqual({ expr, result })
  })

  test('answers a JSON array in the same order, or as one when it holds one', () => {
    const results = [
      { expr: '1440 * 8 / 12', result: 960 },
      { expr: '(952 - 16) / 2', result: 468 },
      { expr: 'floor(390 * 0.6)', result: 234 }
    ]
    expect(calc(JSON.stringify(results.map(({ expr }) => expr)))).toEqual({ results })
    expect(calc('["2 + 2"]')).toEqual({ expr: '2 + 2', result: 4 })
  })

  test('answers an expression that fails beside those that do not', () => {
    expect(calc('["2 + 2", "2 +", "3 * 3"]').results).toEqual([
      { expr: '2 + 2', result: 4 },
      { expr: '2 +', error: 'Expected expression after + at character 3' },
      { expr: '3 * 3', result: 9 }
    ])
  })

  test.each([
    ['1 / 0', 'Produced Infinity'],
    ['0 / 0', 'Produced NaN'],
    ['["2 + 2", 3]', 'A JSON array of expressions must contain only strings']
  ])('has an error rather than a number for %s', (expr, error) => {
    expect(calc(expr)).toEqual({ expr, error })
  })

  test('takes JSON that is no array for an expression', () => {
    expect(calc('{"a": 1}').error).toContain('Unexpected "{"')
  })

  test('names all it can do in its description', () => {
    const functions = ['min', 'max', 'floor', 'ceil', 'round', 'abs', 'sqrt', 'pow']
    expect(new Set<string>(CALC_FUNCTIONS)).toEqual(new Set(functions))
    for (const name of [...functions, '**']) {
      expect(getTool('calc').description).toContain(name)
    }
  })
})
