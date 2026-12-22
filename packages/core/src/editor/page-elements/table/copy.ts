import type { HTMLSource } from '@kalka/engine'

type SpanName = 'colspan' | 'rowspan' | 'span'

/** Says how many rows or columns an element covers; one needs no saying. */
export function setSpan(source: HTMLSource, id: number, name: SpanName, span: number): void {
  source.edit({ op: 'attribute', id, name, value: span > 1 ? String(span) : null })
}

/**
 * Writes an element once more in `parent` and returns the copy's id, null when the page refuses.
 * An `id` names one element of a page, so the copy goes without those in it.
 */
export function copyElement(
  source: HTMLSource,
  id: number,
  parent: number,
  before: number | null
): number | null {
  const known = new Set(source.outline().map((node) => node.id))
  if (source.edit({ op: 'copy', id, parent, before })) return null
  const first = source.outline().find((node) => node.kind === 'element' && !known.has(node.id))
  if (!first) return null
  for (const node of source.elements(first.id))
    if (node.attributes?.id !== undefined)
      source.edit({ op: 'attribute', id: node.id, name: 'id', value: null })
  return first.id
}
