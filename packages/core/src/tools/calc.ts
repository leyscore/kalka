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
    'Arithmetic calculator. ALWAYS use instead of mental math. ' +
    'Pass one expression or a JSON array of expressions — all evaluated in one call. ' +
    `Supports: + - * / % ** ( ) ${CALC_FUNCTIONS.join(' ')}. ` +
    'Examples: "844 - 56 - 96 - 82", \'["1440 * 8 / 12", "(952 - 16) / 2", "floor(390 * 0.6)"]\'',
  execution: RUN.read,
  exposure: { webmcp: false },
  input: v.strictObject({ expr: text('Single expression or JSON array of expressions') }),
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
