import { parseExpressionAt, type Expression, type ObjectExpression, type Property } from 'acorn'

/** What a prop can hold without running code. */
type Data = string | number | boolean | null | Data[] | { [key: string]: Data }

const MAX_DEPTH = 32

class NotDataError extends Error {
  override name = 'NotDataError'
}

function keyOf(property: Property): string {
  const { computed, kind, method, shorthand, key } = property
  if (computed || method || shorthand || kind !== 'init') throw new NotDataError()
  if (key.type === 'Identifier') return key.name
  const name = key.type === 'Literal' ? key.value : undefined
  if (typeof name !== 'string' && typeof name !== 'number') throw new NotDataError()
  return String(name)
}

function readObject({ properties }: ObjectExpression, depth: number): Data {
  // `fromEntries` makes even `__proto__` a plain key.
  return Object.fromEntries(
    properties.map((property) => {
      if (property.type === 'SpreadElement') throw new NotDataError()
      return [keyOf(property), readData(property.value, depth)]
    })
  )
}

function readData(expression: Expression, depth = 0): Data {
  if (depth > MAX_DEPTH) throw new NotDataError()
  const inner = depth + 1
  if (expression.type === 'ObjectExpression') return readObject(expression, inner)
  if (expression.type === 'ArrayExpression') {
    return expression.elements.map((item) => {
      if (item === null || item.type === 'SpreadElement') throw new NotDataError()
      return readData(item, inner)
    })
  }
  if (expression.type === 'UnaryExpression' && ['-', '+'].includes(expression.operator)) {
    const amount = readData(expression.argument, inner)
    if (typeof amount === 'number') return expression.operator === '-' ? -amount : amount
  }
  if (expression.type === 'Literal') {
    const { value } = expression
    // A regular expression is an object and `2n` a bigint; `1e999` is not finite.
    if (value === null || typeof value === 'string' || typeof value === 'boolean') return value
    if (typeof value === 'number' && Number.isFinite(value)) return value
  }
  throw new NotDataError()
}

/**
 * The value of an expression that is only data: text, numbers, and lists or objects of them. Null
 * for anything that would have to run, such as a call or a name, and for a syntax error.
 */
export function readLiteral(source: string): { value: Data } | null {
  try {
    const expression = parseExpressionAt(source, 0, { ecmaVersion: 'latest' })
    const rest = source.slice(expression.end)
    return rest.trim() === '' ? { value: readData(expression) } : null
  } catch {
    return null
  }
}
