import type { ESTree, Scope, SourceCode, Variable } from '@oxlint/plugins'

/** The variable an identifier refers to, following the scopes outwards from where it stands. */
export function bindingOf(code: SourceCode, identifier: ESTree.Node): Variable | undefined {
  if (identifier.type !== 'Identifier') return undefined
  for (let scope: Scope | null = code.getScope(identifier); scope; scope = scope.upper) {
    const variable = scope.set.get(identifier.name)
    if (variable) return variable
  }
  return undefined
}

/** Whether an identifier called one of `names` is the runtime's own, with no local declaration. */
export function isRuntimeGlobal(
  code: SourceCode,
  node: ESTree.Node | null | undefined,
  ...names: string[]
): boolean {
  if (node?.type !== 'Identifier' || !names.includes(node.name)) return false
  return !bindingOf(code, node)?.defs.length
}

/** The type a variable is declared with, and the declaration that carries it. */
export function annotationOf(
  variable: Variable
): { type: ESTree.TSType; declaration: ESTree.Node } | undefined {
  for (const declaration of variable.identifiers) {
    const type = declaration.typeAnnotation?.typeAnnotation
    if (type) return { type, declaration }
  }
  return undefined
}

/** The declarator of a `const` that nothing writes to after its initializer. */
export function constantDeclarator(variable: Variable): ESTree.VariableDeclarator | undefined {
  if (variable.references.some((use) => use.isWrite() && !use.init)) return undefined
  for (const { node } of variable.defs) {
    if (node.type !== 'VariableDeclarator') continue
    const { parent } = node
    if (node.init && parent.type === 'VariableDeclaration' && parent.kind === 'const') return node
  }
  return undefined
}
