import { describe, expect, test } from 'bun:test'

import {
  CALC_FUNCTIONS,
  CalcSyntaxError,
  evaluateExpression
} from '@kalka/core/tools/calc/expression'

/** What refusing the expression says. Anything but a syntax error is a failure of the test. */
function refusal(expression: string): string {
  try {
    return `accepted as ${evaluateExpression(expression)}`
  } catch (error) {
    if (error instanceof CalcSyntaxError) return error.message
    throw error
  }
}

describe('what an expression is worth', () => {
  const EXPRESSIONS: Record<string, Array<[expression: string, value: number]>> = {
    'the four operations and the remainder': [
      ['844 - 56 - 96 - 82', 610],
      ['1440 * 8 / 12', 960],
      ['7 / 2', 3.5],
      ['10 % 3', 1],
      ['-10 % 3', -1]
    ],
    'the order they are done in': [
      ['2 + 2 * 2', 6],
      ['(2 + 2) * 2', 8],
      ['(952 - 16) / 2', 468]
    ],
    'ways to write a number, and space around it': [
      ['1e3', 1000],
      ['1E3 + 1', 1001],
      ['2.5e-2', 0.025],
      ['.5 + 1', 1.5],
      ['1.', 1],
      ['  8   *   4  ', 32]
    ],
    signs: [
      ['-5', -5],
      ['+5', 5],
      ['3 - -2', 5],
      ['3 * -2', -6],
      ['-(2 + 3)', -5]
    ],
    'powers, from the right and before products': [
      ['2 ** 3 ** 2', 512],
      ['3 * 2 ** 3', 24],
      ['2 ** -2', 0.25]
    ],
    // The parser takes a leading sign with its number first, where Python and mathematicians read
    // -(2 ** 2). Callers may rely on it by now.
    'powers of a signed number': [
      ['-2 ** 2', 4],
      ['(-2) ** 2', 4],
      ['-(2 ** 2)', -4]
    ],
    'functions of one number': [
      ['floor(390 * 0.6)', 234],
      ['ceil(1.2)', 2],
      ['round(2.5)', 3],
      ['round(-2.5)', -2],
      ['abs(-4)', 4],
      ['sqrt(16)', 4]
    ],
    'functions of several': [
      ['pow(2, 10)', 1024],
      ['min(3, 1, 2)', 1],
      ['max(3, 1, 2)', 3],
      ['min(3)', 3],
      ['max(1 + 1, 3 - 2)', 2],
      ['floor(min(4.7, 9))', 4]
    ],
    'what is not a real number, left to the caller to report': [
      ['1 / 0', Number.POSITIVE_INFINITY],
      ['-1 / 0', Number.NEGATIVE_INFINITY],
      ['0 / 0', Number.NaN],
      ['0 % 0', Number.NaN],
      ['sqrt(-1)', Number.NaN]
    ]
  }

  test.each(Object.entries(EXPRESSIONS))('%s', (_, cases) => {
    expect(cases.map(([expression]) => [expression, evaluateExpression(expression)])).toEqual(cases)
  })

  test('min and max of more numbers than a call can be given', () => {
    // V8 runs out of stack when some 125,000 arguments are spread.
    const last = 199_999
    const numbers = Array.from({ length: last + 1 }, (_, index) => index).join(',')
    expect(evaluateExpression(`min(${numbers})`)).toBe(0)
    expect(evaluateExpression(`max(${numbers})`)).toBe(last)
  })
})

describe('an expression is refused', () => {
  /** What is said, and the expressions it is said of: first the parser's words, then ours. */
  const REASONS: Record<string, string[]> = {
    'Expression is empty': ['', '   '],
    'Expected expression after +': ['1 +'],
    'Expected )': ['pow(2, 10'],
    'Unclosed ( at character 6': ['(1 + 2'],
    'Unexpected ")"': ['1 + 2)'],
    'Unexpected "{"': ['{"a": 1}'],
    'missing unaryOp argument': ['5!'],
    'Variable names cannot start with a number': ['1_000 + 1', '0x10'],

    'more than one expression': ['1 2', '1 ; 2', '3 and 4', 'floor 1'],
    'a name': ['x + 1', 'PI', '12 + $'],
    'property access': ['a.b', '[1,2][0]'],
    'a conditional': ['1 ? 2 : 3'],
    'is not a number': ['"a" + "b"', 'true', 'null']
  }

  test.each(Object.entries(REASONS))('with the reason: %s', (reason, expressions) => {
    for (const expression of expressions) expect(refusal(expression)).toContain(reason)
  })

  test.each([
    ['2 < 3', '<'],
    ['1 == 1', '=='],
    ['1 || 2', '||'],
    ['3 & 4', '&']
  ])('for an operator that is not arithmetic: %s', (expression, operator) => {
    expect(refusal(expression)).toContain(`Unsupported operator '${operator}'`)
  })

  test('for the wrong number of arguments', () => {
    expect(refusal('round(2.345, 2)')).toContain('takes 1 argument, received 2')
    expect(refusal('pow(2)')).toContain('takes 2 arguments, received 1')
  })

  test.each(['random', 'if', 'sin'])('for %s, naming the functions there are', (name) => {
    const message = refusal(`${name}(0)`)
    expect(message).toContain(`Unknown function '${name}'`)
    for (const known of CALC_FUNCTIONS) expect(message).toMatch(new RegExp(`\\b${known}\\b`))
  })
})

describe('an expression cannot reach the program', () => {
  test.each(['constructor', 'toString', 'valueOf', 'hasOwnProperty', '__defineGetter__'])(
    'through %s, which every object has',
    (name) => expect(refusal(`${name}(1)`)).toContain('Unknown function')
  )

  test.each([
    'this',
    'globalThis',
    'process',
    'Math',
    'Math.random()',
    'Function("return 1")()',
    'constructor',
    'constructor.constructor("return 1")()',
    '__proto__'
  ])('through %s', (expression) => {
    expect(refusal(expression)).not.toStartWith('accepted')
  })
})
