import jsep, { type Expression, type Identifier, type Literal } from 'jsep'

import { messageOf } from '#core/tools/layers'

/**
 * Works out the expressions given to the `calc` tool.
 *
 * They come from a model, so nothing is ever compiled into JavaScript: `jsep` parses the text, and
 * the tree is computed here from the tables below. What they do not list (names, property access,
 * arrays, comparisons, conditions) is refused with a message that says what it was, and no object
 * of the host can be reached.
 */

interface MathFunction {
  /** The fewest and the most arguments it takes. */
  takes: readonly [least: number, most: number]
  of: (values: readonly number[]) => number
}

const ofOne = (compute: (value: number) => number): MathFunction => ({
  takes: [1, 1],
  of: ([value]) => compute(value)
})

/** Folds the arguments two by two: an expression can list more than one call could spread. */
const ofAny = (choose: (one: number, other: number) => number): MathFunction => ({
  takes: [1, Infinity],
  of: (values) => values.reduce((chosen, value) => choose(chosen, value))
})

const FUNCTIONS = {
  min: ofAny(Math.min),
  max: ofAny(Math.max),
  floor: ofOne(Math.floor),
  ceil: ofOne(Math.ceil),
  round: ofOne(Math.round),
  abs: ofOne(Math.abs),
  sqrt: ofOne(Math.sqrt),
  pow: { takes: [2, 2], of: ([base, exponent]) => base ** exponent }
} satisfies Record<string, MathFunction>

export type CalcFunction = keyof typeof FUNCTIONS

export const CALC_FUNCTIONS = Object.keys(FUNCTIONS) as CalcFunction[]

/** Maps, so that a name an object inherits, such as `constructor`, is not among the known ones. */
const functions = new Map<string, MathFunction>(Object.entries(FUNCTIONS))

const infix = new Map<string, (left: number, right: number) => number>(
  Object.entries({
    '+': (left, right) => left + right,
    '-': (left, right) => left - right,
    '*': (left, right) => left * right,
    '/': (left, right) => left / right,
    '%': (left, right) => left % right,
    '**': (left, right) => left ** right
  } satisfies Record<string, (left: number, right: number) => number>)
)

const signs = new Map([
  ['+', 1],
  ['-', -1]
])

export const CALC_OPERATORS = [...infix.keys()]

/** Input that is not arithmetic; its message is meant for whoever wrote the expression. */
export class CalcSyntaxError extends Error {
  override readonly name = 'CalcSyntaxError'
}

const refuse = (why: string): never => {
  throw new CalcSyntaxError(why)
}

/** What to call the syntax a model is most likely to try. */
const SYNTAX_NAMES = new Map([
  ['ArrayExpression', 'an array'],
  ['Compound', 'more than one expression'],
  ['ConditionalExpression', 'a conditional'],
  ['Identifier', 'a name'],
  ['MemberExpression', 'property access'],
  ['ThisExpression', 'this']
])

const nameOf = ({ type }: Expression): string => SYNTAX_NAMES.get(type) ?? `'${type}'`

function describeCount([least, most]: MathFunction['takes']): string {
  if (most === Infinity) return `at least ${least} argument(s)`
  return least === 1 ? '1 argument' : `${least} arguments`
}

function call(callee: Expression, given: Expression[]): number {
  if (callee.type !== 'Identifier') return refuse(`Cannot call ${nameOf(callee)}`)
  const { name } = callee as Identifier
  const called = functions.get(name)
  if (!called) return refuse(`Unknown function '${name}'; supported: ${CALC_FUNCTIONS.join(', ')}`)
  const values = given.map(compute)
  const [least, most] = called.takes
  if (values.length < least || values.length > most) {
    return refuse(`'${name}' takes ${describeCount(called.takes)}, received ${values.length}`)
  }
  return called.of(values)
}

function compute(node: Expression): number {
  // jsep types its nodes by a string any plugin may extend, so each case names the one it handles.
  switch (node.type) {
    case 'Literal': {
      const { value, raw } = node as Literal
      return typeof value === 'number' ? value : refuse(`'${raw}' is not a number`)
    }
    case 'CallExpression': {
      const { callee, arguments: given } = node as jsep.CallExpression
      return call(callee, given)
    }
    case 'BinaryExpression': {
      const { left, operator, right } = node as jsep.BinaryExpression
      const apply = infix.get(operator)
      if (apply) return apply(compute(left), compute(right))
      return refuse(`Unsupported operator '${operator}'; supported: ${CALC_OPERATORS.join(' ')}`)
    }
    case 'UnaryExpression': {
      const { operator, argument } = node as jsep.UnaryExpression
      const sign = signs.get(operator)
      return sign ? sign * compute(argument) : refuse(`Unsupported operator '${operator}'`)
    }
    default:
      return refuse(`Expression uses ${nameOf(node)}, which calc does not accept`)
  }
}

/**
 * The value of an arithmetic expression, or a `CalcSyntaxError` when it is not one. A sound
 * expression can still have no finite value, as `1 / 0` does; the caller decides what to say then.
 */
export function evaluateExpression(source: string): number {
  if (!source.trim()) return refuse('Expression is empty')
  let tree
  try {
    tree = jsep(source)
  } catch (error) {
    // jsep already says which character it stopped at.
    return refuse(messageOf(error))
  }
  return compute(tree)
}
