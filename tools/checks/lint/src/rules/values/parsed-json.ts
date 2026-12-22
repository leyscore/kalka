import { rule } from '#lint/rule.ts'
import { isRuntimeGlobal } from '#lint/syntax/bindings.ts'
import { propertyOf, readsMember } from '#lint/syntax/members.ts'
import { argumentsOf } from '#lint/syntax/types.ts'
import { bareExpression, bareType, type Assertion } from '#lint/syntax/wrappers.ts'
import type { ESTree, SourceCode } from '@oxlint/plugins'

/** The value under assertion, before any `await` and any assertion layered below this one. */
function assertedValue(node: ESTree.Node): ESTree.Node {
  if (node.type === 'AwaitExpression') return assertedValue(node.argument)
  const inner = bareExpression(node)
  return inner === node ? node : assertedValue(inner)
}

/** `JSON.parse(...)`, or the `.json()` of a response or a file. */
function readsJSON(node: ESTree.Node, code: SourceCode): boolean {
  if (node.type !== 'CallExpression' || node.callee.type !== 'MemberExpression') return false
  const { callee } = node
  if (propertyOf(callee) === 'json') return node.arguments.length === 0
  return (
    propertyOf(callee) === 'parse' &&
    (isRuntimeGlobal(code, callee.object, 'JSON') ||
      readsMember(callee.object, ['globalThis', 'self', 'window'], ['JSON']))
  )
}

/** `unknown`, or a promise of it for a `.json()` that is not awaited yet. */
function claimsNothing(type: ESTree.TSType): boolean {
  const bare = bareType(type)
  const [settled, ...rest] = argumentsOf(bare, 'Promise') ?? []
  if (settled && rest.length === 0) return claimsNothing(settled)
  return bare.type === 'TSUnknownKeyword'
}

export const noUnvalidatedJSONParse = rule({
  about: 'Parsed JSON gets its type from a schema, never from an assertion.',
  message:
    'Validate this JSON with v.safeParse(v.pipe(v.string(), v.parseJson(), Schema), text), reading a Response with text() first, or keep it unknown and narrow.',
  visit({ code, flag }) {
    const check = (assertion: Assertion): void => {
      if (claimsNothing(assertion.typeAnnotation)) return
      if (readsJSON(assertedValue(assertion.expression), code)) flag(assertion)
    }
    return { TSAsExpression: check, TSTypeAssertion: check }
  }
})
