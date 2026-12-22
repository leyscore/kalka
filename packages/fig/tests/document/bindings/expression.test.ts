import { describe, expect, test } from 'bun:test'

import { linearVariableExpression } from '#fig/node-change/variable/expression'

import { nodeChangeToProps } from '@kalka/fig/node-change'
import type { VariableDataEntry } from '@kalka/kiwi/fig/codec'

const REFERENCE = { guid: { sessionID: 1, localID: 2 } }
const variable: VariableDataEntry = { dataType: 'ALIAS', value: { alias: REFERENCE } }
const number = (floatValue: number): VariableDataEntry => ({
  dataType: 'FLOAT',
  value: { floatValue }
})

const calling =
  (expressionFunction: string) =>
  (...expressionArguments: VariableDataEntry[]): VariableDataEntry => ({
    dataType: 'EXPRESSION',
    value: { expressionValue: { expressionFunction, expressionArguments } }
  })
const product = calling('MULTIPLY')
const asText = calling('STRINGIFY')
const isTruthy = calling('IS_TRUTHY')

/** What a frame gets from a field that is set by an expression. */
function boundTo(variableField: 'OPACITY' | 'WIDTH' | 'VISIBLE', variableData: VariableDataEntry) {
  const entries = [{ variableField, variableData }]
  const props = nodeChangeToProps({ type: 'FRAME', parameterConsumptionMap: { entries } }, [])
  return { variables: props.boundVariables, scales: props.variableBindingScales }
}

describe('an expression that comes down to one variable', () => {
  test.each([
    ['a product of it', product(number(2), product(variable, number(0.25))), 0.5],
    ['it as text', asText(variable), 1],
    ['whether it is true', isTruthy({ ...variable, resolvedDataType: 'BOOLEAN' }), 1],
    ['whether it has text', isTruthy({ ...variable, resolvedDataType: 'STRING' }), 1]
  ])('is that variable: %s', (_what, expression, multiplier) => {
    expect(linearVariableExpression(expression)).toEqual({ reference: REFERENCE, multiplier })
  })

  test('sets a field of a layer, at a scale when it is a product', () => {
    // Figma has opacity in hundredths.
    expect(boundTo('OPACITY', product(number(0.5), variable))).toEqual({
      variables: { opacity: '1:2' },
      scales: { opacity: 0.005 }
    })
    expect(boundTo('VISIBLE', isTruthy(variable))).toEqual({
      variables: { visible: '1:2' },
      scales: {}
    })
  })
})

// Reading these as something else would lose them when the file is saved.
describe('any other expression is refused', () => {
  const nested = Array.from({ length: 66 }).reduce<VariableDataEntry>(
    (inner) => product(number(1), inner),
    variable
  )

  test.each<[string, VariableDataEntry, string]>([
    ['two variables', product(variable, variable), 'one alias'],
    ['nothing at all', { dataType: 'EXPRESSION' }, 'Missing'],
    ['a sum', calling('ADD')(), 'Unsupported'],
    ['too large', product(number(Number.MAX_VALUE), number(2), variable), 'non-finite'],
    ['too deep', nested, 'maximum depth'],
    ['a product as text', asText(product(number(2), variable)), 'STRINGIFY'],
    // This one is a product by 1, which would become the variable alone.
    ['a product of three as text', asText(product(number(2), number(0.5), variable)), 'STRINGIFY'],
    ['two variables as text', asText(variable, variable), 'STRINGIFY'],
    ['whether nothing is true', isTruthy(), 'one alias'],
    ['whether two are true', isTruthy(variable, variable), 'one alias'],
    ['whether a product is true', isTruthy(product(number(2), variable)), 'one alias']
  ])('%s', (_what, expression, message) => {
    expect(() => linearVariableExpression(expression)).toThrow(message)
  })

  test('also where it sets a field of a layer', () => {
    expect(() => boundTo('WIDTH', product(number(2), number(3)))).toThrow('one alias')
  })
})
