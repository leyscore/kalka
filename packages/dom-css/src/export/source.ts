import { es } from '@kalka/emit'

/** Helpers for the source files that exports write, whose syntax trees come from `@kalka/emit`. */

type Entries = Parameters<typeof es.object>[0]

/** A plain value as source writes it. */
export function valueNode(value: string | number | boolean): es.SyntaxNode {
  if (typeof value === 'number') return es.number(value)
  return typeof value === 'string' ? es.string(value) : es.parseExpression(String(value))
}

export const stringsNode = (values: readonly string[]) => es.array(values.map(es.string))

/** An object without the entries that are left out by having no value. */
export const objectNode = (
  entries: Record<string, string | number | boolean | es.SyntaxNode | undefined>
): es.SyntaxNode =>
  es.object(
    Object.entries(entries).flatMap(([key, value]): Entries => {
      if (value === undefined) return []
      return [[key, typeof value === 'object' ? value : valueNode(value)]]
    })
  )

/** Statements put together as the text of a module. */
export const moduleNode = (body: es.SyntaxNode[]): es.SyntaxNode => ({
  type: 'Program',
  sourceType: 'module',
  body
})
