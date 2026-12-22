import type { VariableAnyValue, VariableDataEntry } from '@kalka/kiwi/fig/codec'

type Reference = NonNullable<VariableAnyValue['alias']>
type Operation = NonNullable<VariableAnyValue['expressionValue']>

/** What a field is bound to: a variable times a constant, or the constant alone. */
interface LinearValue {
  multiplier: number
  reference?: Reference
}

/** How deep operations may be nested, so a damaged file cannot exhaust the stack. */
const MAX_DEPTH = 64

/**
 * Operations that only convert the variable: Figma shows a number or a boolean as text, and
 * shows a layer when its variable is true. The binding converts the value itself, by its field.
 */
const CONVERSIONS: ReadonlySet<string | undefined> = new Set(['STRINGIFY', 'IS_TRUTHY'])

function checkDepth(depth: number): void {
  if (depth > MAX_DEPTH) throw new Error('Variable expression exceeds maximum depth')
}

function convertedVariable({
  expressionFunction,
  expressionArguments = []
}: Operation): LinearValue {
  const reference = expressionArguments.at(0)?.value?.alias
  if (!reference || expressionArguments.length > 1)
    throw new Error(`Variable expression ${expressionFunction} must wrap one alias`)
  return { multiplier: 1, reference }
}

function product(factors: VariableDataEntry[], depth: number): LinearValue {
  const values = factors.map((factor) => linearVariableExpression(factor, depth))
  const references = values.flatMap((value) => value?.reference ?? [])
  if (values.includes(undefined) || references.length > 1)
    throw new Error('Variable expression is not a constant multiplied by one alias')
  const multiplier = values.reduce((total, value) => total * (value?.multiplier ?? 1), 1)
  if (!Number.isFinite(multiplier))
    throw new Error('Variable expression has a non-finite multiplier')
  return references.length > 0 ? { multiplier, reference: references[0] } : { multiplier }
}

/**
 * Reads a binding as a variable times a constant. An expression that is anything else throws,
 * as reading it any other way would only come near its value; other values give undefined.
 */
export function linearVariableExpression(
  data: VariableDataEntry | undefined,
  depth = 0
): LinearValue | undefined {
  checkDepth(depth)
  const { alias, floatValue, expressionValue: operation } = data?.value ?? {}
  if (data?.dataType === 'EXPRESSION' && !operation)
    throw new Error('Missing variable expression value')
  if (alias) return { multiplier: 1, reference: alias }
  if (Number.isFinite(floatValue)) return { multiplier: Number(floatValue) }
  if (!operation) return undefined
  const { expressionFunction, expressionArguments = [] } = operation
  if (CONVERSIONS.has(expressionFunction)) return convertedVariable(operation)
  if (expressionFunction !== 'MULTIPLY' || expressionArguments.length === 0)
    throw new Error(`Unsupported variable expression ${expressionFunction}`)
  return product(expressionArguments, depth + 1)
}

/** Calls `visit` with every variable a value names, in operations however deep. */
export function visitVariableReferences(
  data: VariableDataEntry | undefined,
  visit: (reference: Reference) => void,
  depth = 0
): void {
  checkDepth(depth)
  const { alias, expressionValue } = data?.value ?? {}
  if (alias) visit(alias)
  for (const argument of expressionValue?.expressionArguments ?? [])
    visitVariableReferences(argument, visit, depth + 1)
}
