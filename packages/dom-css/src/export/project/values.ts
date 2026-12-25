import { es } from '@kalka/emit'

import type { ChosenValue } from './types'
import { usualValue } from './unify'

const nothing = es.identifier('undefined')

/** `page === 'pricing' ? 'link active' : 'link'`, the usual value being the one for the rest. */
export function chosenValue(
  { by, values }: ChosenValue,
  written: (value: string) => es.SyntaxNode
): es.SyntaxNode {
  const nodeOf = (value: string | null) => (value === null ? nothing : written(value))
  const usual = usualValue(values)
  let expression = nodeOf(usual)
  for (const [choice, value] of [...values].toReversed()) {
    if (value === usual) continue
    expression = {
      type: 'ConditionalExpression',
      test: {
        type: 'BinaryExpression',
        operator: '===',
        left: es.identifier(by),
        right: es.string(choice)
      },
      consequent: nodeOf(value),
      alternate: expression
    }
  }
  return expression
}
