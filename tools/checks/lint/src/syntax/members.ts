import type { ESTree } from '@oxlint/plugins'

/** The property a member expression names in the source: `a.b` and `a['b']`, not `a[b]`. */
export function propertyOf(node: ESTree.Node | null | undefined): string | undefined {
  if (node?.type !== 'MemberExpression') return undefined
  const { computed, property } = node
  if (!computed) return property.type === 'Identifier' ? property.name : undefined
  return stringValue(property)
}

export function stringValue(node: ESTree.Node | null | undefined): string | undefined {
  return node?.type === 'Literal' && typeof node.value === 'string' ? node.value : undefined
}

export function isNamed(node: ESTree.Node | null | undefined, ...names: string[]): boolean {
  return node?.type === 'Identifier' && names.includes(node.name)
}

/** Whether `node` reads one of `properties` off a plain identifier called one of `owners`. */
export function readsMember(
  node: ESTree.Node | null | undefined,
  owners: readonly string[],
  properties: readonly string[]
): boolean {
  const property = propertyOf(node)
  return (
    node?.type === 'MemberExpression' &&
    property !== undefined &&
    properties.includes(property) &&
    isNamed(node.object, ...owners)
  )
}

/** The nodes that enclose `node`, nearest first. */
export function* ancestors(node: ESTree.Node): Generator<ESTree.Node> {
  for (let current = node.parent; current; current = current.parent) yield current
}
