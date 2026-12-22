import { rule } from '#lint/rule.ts'
import { annotationOf, bindingOf, constantDeclarator } from '#lint/syntax/bindings.ts'
import { ancestors } from '#lint/syntax/members.ts'
import { argumentsOf } from '#lint/syntax/types.ts'
import { bareType, isAssertion, withoutParentheses, type Assertion } from '#lint/syntax/wrappers.ts'
import type { ESTree, SourceCode, Variable } from '@oxlint/plugins'

/** How much a wide type still says: nothing, that it is an object, or that it has string keys. */
type Width = 'anything' | 'object' | 'record'

/** What the source shows about a value: the type it was given, or only that it has a known form. */
type Evidence = ESTree.TSType | 'known form'

const KNOWN_FORMS = new Set([
  'ArrayExpression',
  'ArrowFunctionExpression',
  'ClassExpression',
  'FunctionExpression',
  'Literal',
  'NewExpression',
  'TemplateLiteral'
])

const FUNCTIONS = new Set([
  'ArrowFunctionExpression',
  'FunctionDeclaration',
  'FunctionExpression',
  'TSDeclareFunction',
  'TSEmptyBodyFunctionExpression'
])

const functionAround = (node: ESTree.Node): ESTree.Node | undefined =>
  ancestors(node).find(({ type }) => FUNCTIONS.has(type))

function saysNothing(type: ESTree.TSType): boolean {
  return /^TS(?:Any|Unknown)Keyword$/.test(bareType(type).type)
}

/** The part of an object type between `Readonly<` and `>`. */
function mutableForm(type: ESTree.TSType): ESTree.TSType {
  const bare = bareType(type)
  const inner = argumentsOf(bare, 'Readonly')?.[0]
  return inner ? mutableForm(inner) : bare
}

function isAnyKey(type: ESTree.TSType): boolean {
  const bare = bareType(type)
  if (bare.type === 'TSUnionType') return bare.types.every(isAnyKey)
  return (
    /^TS(?:Number|String|Symbol)Keyword$/.test(bare.type) ||
    argumentsOf(bare, 'PropertyKey') !== undefined
  )
}

/** `Record<string, unknown>` and its spelling as an index signature. */
function isWideRecord(type: ESTree.TSType): boolean {
  const object = mutableForm(type)
  const entry = argumentsOf(object, 'Record')
  if (entry) {
    const [key, value, ...rest] = entry
    return key && value && rest.length === 0 ? isAnyKey(key) && saysNothing(value) : false
  }
  if (object.type !== 'TSTypeLiteral') return false
  const [member, ...others] = object.members
  if (others.length > 0 || member?.type !== 'TSIndexSignature') return false
  const [key, ...moreKeys] = member.parameters
  return (
    key !== undefined &&
    moreKeys.length === 0 &&
    isAnyKey(key.typeAnnotation.typeAnnotation) &&
    saysNothing(member.typeAnnotation.typeAnnotation)
  )
}

function widthOf(type: ESTree.TSType | undefined): Width | undefined {
  if (!type) return undefined
  if (saysNothing(type)) return 'anything'
  if (bareType(type).type === 'TSObjectKeyword') return 'object'
  return isWideRecord(type) ? 'record' : undefined
}

/** Whether every value of `type` is an object, so that asserting it narrows `object`. */
function isObjectType(type: ESTree.TSType): boolean {
  const bare = bareType(type)
  switch (bare.type) {
    case 'TSArrayType':
    case 'TSConstructorType':
    case 'TSFunctionType':
    case 'TSMappedType':
    case 'TSObjectKeyword':
    case 'TSTupleType':
      return true
    case 'TSTypeLiteral':
      return bare.members.length > 0
    case 'TSIntersectionType':
      return bare.types.every(isObjectType)
    case 'TSTypeOperator':
      return bare.operator === 'readonly' && isObjectType(bare.typeAnnotation)
    default:
      return false
  }
}

/** Whether `type` names fields, or gives its values a type, which a wide record does not. */
function detailsRecord(type: ESTree.TSType): boolean {
  const object = mutableForm(type)
  if (object.type === 'TSTypeLiteral')
    return object.members.some((member) => member.type !== 'TSIndexSignature')
  const [key, value, ...rest] = argumentsOf(object, 'Record') ?? []
  return key !== undefined && value !== undefined && rest.length === 0 && !saysNothing(value)
}

/** What shows the type of `expression` within the function `scope`, through its constants. */
function evidenceFor(
  expression: ESTree.Expression,
  scope: ESTree.Node | undefined,
  code: SourceCode,
  seen: Set<Variable>
): Evidence | undefined {
  const value = withoutParentheses(expression)
  if (isAssertion(value)) return widthOf(value.typeAnnotation) ? undefined : value.typeAnnotation
  if (KNOWN_FORMS.has(value.type)) return 'known form'
  if (value.type === 'ObjectExpression')
    return value.properties.length > 0 ? 'known form' : undefined

  const variable = bindingOf(code, value)
  if (!variable || seen.has(variable)) return undefined
  seen.add(variable)

  const annotation = annotationOf(variable)
  if (annotation) {
    const { declaration, type } = annotation
    return functionAround(declaration) === scope && !widthOf(type) ? type : undefined
  }
  const declarator = constantDeclarator(variable)
  if (!declarator?.init || functionAround(declarator) !== scope) return undefined
  return evidenceFor(declarator.init, scope, code, seen)
}

interface Widening {
  width: Width
  evidence: Evidence
  declarator: ESTree.VariableDeclarator
}

/** How a constant was declared wider than the value it starts with, if it was. */
function wideningOf(variable: Variable, code: SourceCode): Widening | undefined {
  const declarator = constantDeclarator(variable)
  if (!declarator?.init) return undefined
  // A destructured constant takes only a part of the value, which has a type of its own.
  if (declarator.id.type !== 'Identifier') return undefined

  const initial = withoutParentheses(declarator.init)
  const assertedWidth = isAssertion(initial) ? widthOf(initial.typeAnnotation) : undefined
  const width = widthOf(annotationOf(variable)?.type) ?? assertedWidth
  if (!width) return undefined

  const original = isAssertion(initial) && assertedWidth ? initial.expression : initial
  const evidence = evidenceFor(original, functionAround(declarator), code, new Set([variable]))
  return evidence && { width, evidence, declarator }
}

/** Whether asserting `type` brings back something the widening had thrown away. */
function recovers(type: ESTree.TSType, { evidence, width }: Widening, code: SourceCode): boolean {
  if (widthOf(type)) return false
  if (width === 'anything') return true
  const spelling = (written: ESTree.TSType): string =>
    code.getText(bareType(written)).replaceAll(/\s/g, '')
  if (evidence !== 'known form' && spelling(evidence) === spelling(type)) return true
  return width === 'object' ? isObjectType(type) : detailsRecord(type)
}

export const noWidenThenAssert = rule({
  about: 'A constant keeps the type of its value instead of losing it and asserting it back.',
  message: 'Keep the precise type from the start, and parse outside input once.',
  visit({ code, flag }) {
    const check = (assertion: Assertion): void => {
      const target = withoutParentheses(assertion.expression)
      const variable = bindingOf(code, target)
      const widening = variable && wideningOf(variable, code)
      if (!widening || target.type !== 'Identifier') return
      const { declarator } = widening
      if (assertion.start <= declarator.end) return
      if (functionAround(assertion) !== functionAround(declarator)) return
      if (recovers(assertion.typeAnnotation, widening, code))
        flag(
          assertion,
          `'${target.name}' was declared wider than its value and is asserted back here; keep the precise type from the start.`
        )
    }
    return { TSAsExpression: check, TSTypeAssertion: check }
  }
})
