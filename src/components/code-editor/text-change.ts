import type { ChangeSpec, Text } from '@codemirror/state'

/**
 * The change from a document to new text, over the one span that differs, so that the cursor and
 * scroll position outside it stay put when generated code changes one value.
 */
export function changeTo(doc: Text, next: string): ChangeSpec | null {
  const current = doc.toString()
  if (current === next) return null
  const shorter = Math.min(current.length, next.length)
  let start = 0
  while (start < shorter && current[start] === next[start]) start++
  let to = current.length
  let nextTo = next.length
  while (Math.min(to, nextTo) > start && current[to - 1] === next[nextTo - 1]) {
    to--
    nextTo--
  }
  return { from: start, to, insert: next.slice(start, nextTo) }
}
