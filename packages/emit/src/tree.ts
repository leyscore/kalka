/** A syntax node of any of the grammars acorn parses and esrap prints: ESTree, its TypeScript and JSX extensions. */
export interface SyntaxNode {
  type: string
  [field: string]: unknown
}

export function isNode(value: unknown): value is SyntaxNode {
  if (value === null || typeof value !== 'object') return false
  return 'type' in value
}

/**
 * Copies a node, passing each node right below it through `edit`: what it returns takes the
 * child's place, and `null` leaves a list without that entry. Fields that hold no node are kept,
 * so a caller that recurses from `edit` rewrites a whole tree without knowing its grammar.
 */
export function mapChildren(
  parent: SyntaxNode,
  edit: (node: SyntaxNode) => SyntaxNode | null
): SyntaxNode {
  const mapped = Object.entries(parent).map(([field, held]): [string, unknown] => {
    if (Array.isArray(held)) {
      const entries: unknown[] = held
      return [
        field,
        entries.flatMap((entry) => {
          if (!isNode(entry)) return [entry]
          return edit(entry) ?? []
        })
      ]
    }
    return [field, isNode(held) ? edit(held) : held]
  })
  return Object.assign({ type: parent.type }, Object.fromEntries(mapped))
}
