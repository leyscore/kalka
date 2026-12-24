import * as v from 'valibot'

import { text } from '#core/tools/input'
import { reporting } from '#core/tools/layers'
import { RUN, defineTool } from '#core/tools/schema'

import { CALC_FUNCTIONS, evaluateExpression } from './calc/expression'

function solve(expr: string) {
  const result = reporting(() => evaluateExpression(expr))
  if (typeof result !== 'number') return { expr, ...result }
  return Number.isFinite(result) ? { expr, result } : { expr, error: `Produced ${result}` }
}

const ExpressionList = v.pipe(v.string(), v.parseJson(), v.array(v.string()))

export const calc = defineTool({
  name: 'calc',
  description:
    'Work out sums that are long or must be exact. Simple ones need no call. ' +
    `It knows + - * / % ** ( ) and ${CALC_FUNCTIONS.join(', ')}. ` +
    'Give it "(1440 - 2 * 64) / 3", or several at once as a JSON array: ' +
    '\'["375 - 2 * 16", "round(1200 * 0.618)"]\'.',
  execution: RUN.read,
  exposure: { webmcp: false },
  input: v.strictObject({ expr: text('An expression, or a JSON array of them') }),
  execute(_figma, { expr }) {
    const list = v.safeParse(ExpressionList, expr)
    // Only an item of an array has a path; any other issue means the text is itself an expression.
    if (list.issues?.some(({ path }) => path)) {
      return { expr, error: 'A JSON array of expressions must contain only strings' }
    }
    const results = (list.success ? list.output : [expr]).map(solve)
    return results.length === 1 ? results[0] : { results }
  }
})
