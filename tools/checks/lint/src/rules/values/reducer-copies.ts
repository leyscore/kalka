import { rule } from '#lint/rule.ts'
import {
  annotationOf,
  bindingOf,
  constantDeclarator,
  isRuntimeGlobal
} from '#lint/syntax/bindings.ts'
import { ancestors, propertyOf } from '#lint/syntax/members.ts'
import { argumentsOf } from '#lint/syntax/types.ts'
import { bareExpression, bareType } from '#lint/syntax/wrappers.ts'
import type { ESTree, SourceCode, Variable } from '@oxlint/plugins'

const COPIES_ARRAY = /^(?:concat|slice|toReversed|toSorted|toSpliced|with)$/
const KEEPS_ARRAY = /^(?:concat|filter|flatMap|map|slice|toReversed|toSorted|toSpliced)$/

interface Reducer {
  accumulator: Variable
  initial: ESTree.Node | undefined
}

/** A method call or reference, seen through the syntax that leaves its value alone. */
function methodOf(node: ESTree.Node): { name: string; owner: ESTree.Node } | undefined {
  const member = bareExpression(node)
  const name = propertyOf(member)
  if (name === undefined || member.type !== 'MemberExpression') return undefined
  return { name, owner: bareExpression(member.object) }
}

/** The `reduce` whose callback is the innermost function around `node`. */
function reducerAround(node: ESTree.Node, code: SourceCode): Reducer | undefined {
  let callback: ESTree.Function | ESTree.ArrowFunctionExpression | undefined
  for (const outer of ancestors(node)) {
    if (!callback) {
      if (outer.type === 'FunctionDeclaration') return undefined
      if (outer.type === 'ArrowFunctionExpression' || outer.type === 'FunctionExpression')
        callback = outer
      continue
    }
    if (bareExpression(outer) === callback) continue
    if (outer.type !== 'CallExpression') return undefined

    const [reducer, initial, ...rest] = outer.arguments
    const isReduce = /^reduce(?:Right)?$/.test(methodOf(outer.callee)?.name ?? '')
    if (!isReduce || rest.length > 0 || !reducer || bareExpression(reducer) !== callback)
      return undefined
    const accumulator = accumulatorOf(callback, code)
    return accumulator && { accumulator, initial }
  }
  return undefined
}

function accumulatorOf(
  callback: ESTree.Function | ESTree.ArrowFunctionExpression,
  code: SourceCode
): Variable | undefined {
  const [first] = callback.params
  const parameter = first?.type === 'AssignmentPattern' ? first.left : first
  if (parameter?.type !== 'Identifier') return undefined
  return code
    .getDeclaredVariables(callback)
    .find(({ identifiers }) => identifiers.some(({ start }) => start === parameter.start))
}

/** The variables `node` takes its value from: its own, then those of the constants behind it. */
function* origins(node: ESTree.Node, code: SourceCode): Generator<Variable> {
  const seen = new Set<Variable>()
  let source: ESTree.Node | null | undefined = node
  while (source) {
    const variable = bindingOf(code, bareExpression(source))
    if (!variable || seen.has(variable)) return
    seen.add(variable)
    yield variable
    const declarator = constantDeclarator(variable)
    source = declarator?.id.type === 'Identifier' ? declarator.init : undefined
  }
}

function isArrayType(type: ESTree.TSType): boolean {
  const bare = bareType(type)
  if (bare.type === 'TSTypeOperator')
    return bare.operator === 'readonly' && isArrayType(bare.typeAnnotation)
  return (
    bare.type === 'TSArrayType' ||
    bare.type === 'TSTupleType' ||
    (argumentsOf(bare, 'Array') ?? argumentsOf(bare, 'ReadonlyArray')) !== undefined
  )
}

/** Whether the code in this file shows that `node` is an array; a doubt counts as no. */
function isArray(node: ESTree.Node, code: SourceCode, seen = new Set<Variable>()): boolean {
  const value = bareExpression(node)
  if (value.type === 'ArrayExpression') return true
  if (value.type === 'CallExpression') {
    const method = methodOf(value.callee)
    return (
      method !== undefined && KEEPS_ARRAY.test(method.name) && isArray(method.owner, code, seen)
    )
  }
  const variable = bindingOf(code, value)
  if (!variable || seen.has(variable)) return false
  seen.add(variable)
  if (variable.references.some((use) => use.isWrite() && !use.init)) return false
  const annotation = annotationOf(variable)
  if (annotation) return isArrayType(annotation.type)
  const declarator = constantDeclarator(variable)
  if (declarator?.id.type !== 'Identifier' || !declarator.init) return false
  return isArray(declarator.init, code, seen)
}

function integer(node: ESTree.Node | undefined): number | undefined {
  if (node?.type === 'UnaryExpression' && node.operator === '-') {
    const value = integer(node.argument)
    return value === undefined ? undefined : -value
  }
  const isNumber = node?.type === 'Literal' && typeof node.value === 'number'
  return isNumber && Number.isFinite(node.value) ? Math.trunc(node.value) : undefined
}

/** `slice(-n)` and `slice(x, n)` keep at most a fixed number of items, so they never add up. */
function keepsFixedCount([start, end]: ESTree.Node[]): boolean {
  return (integer(start) ?? 0) < 0 || (integer(end) ?? -1) >= 0
}

/** The values a call copies in full, given that its method is one that copies. */
function copiedValues(call: ESTree.CallExpression, initial: Reducer['initial'], code: SourceCode) {
  const method = methodOf(call.callee)
  const [first, ...others] = call.arguments
  if (!method) return []
  if (method.name === 'assign' && isRuntimeGlobal(code, method.owner, 'Object')) {
    const isFresh = first !== undefined && bareExpression(first).type === 'ObjectExpression'
    return isFresh ? others : []
  }
  if (method.name === 'from' && isRuntimeGlobal(code, method.owner, 'Array'))
    return first ? [first] : []
  if (!COPIES_ARRAY.test(method.name) || !initial || !isArray(initial, code)) return []
  return method.name === 'slice' && keepsFixedCount(call.arguments) ? [] : [method.owner]
}

export const noReduceAccumulatorCopy = rule({
  about: 'A reducer extends its accumulator instead of copying it at every step.',
  message:
    'Copying the accumulator at every step makes this quadratic: change a fresh one in place, or use flatMap or a loop.',
  visit: ({ code, flag }) => ({
    CallExpression(call) {
      const reducer = reducerAround(call, code)
      if (!reducer) return
      const copiesAccumulator = copiedValues(call, reducer.initial, code).some((value) =>
        origins(value, code).some((variable) => variable === reducer.accumulator)
      )
      if (copiesAccumulator) flag(call)
    }
  })
})
