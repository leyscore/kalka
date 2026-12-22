import type { ESTree } from '@oxlint/plugins'

export type Assertion = ESTree.TSAsExpression | ESTree.TSTypeAssertion

export function isAssertion(node: ESTree.Node): node is Assertion {
  return node.type === 'TSAsExpression' || node.type === 'TSTypeAssertion'
}

/** The type without the parentheses around it. */
export function bareType(type: ESTree.TSType): ESTree.TSType {
  return type.type === 'TSParenthesizedType' ? bareType(type.typeAnnotation) : type
}

export function withoutParentheses(expression: ESTree.Expression): ESTree.Expression {
  return expression.type === 'ParenthesizedExpression'
    ? withoutParentheses(expression.expression)
    : expression
}

/** The expression whose value `node` has, below parentheses, optional chains, and type syntax. */
export function bareExpression(node: ESTree.Node): ESTree.Node {
  switch (node.type) {
    case 'ChainExpression':
    case 'ParenthesizedExpression':
    case 'TSAsExpression':
    case 'TSNonNullExpression':
    case 'TSSatisfiesExpression':
    case 'TSTypeAssertion':
      return bareExpression(node.expression)
    default:
      return node
  }
}
