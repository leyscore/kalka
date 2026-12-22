export type MarkdownSurface = 'message' | 'reasoning'

/** One parser per surface while its text streams, and a fresh one once the text has settled. */
export function markdownRenderKey(text: {
  surface: MarkdownSurface
  mode: 'static' | 'streaming'
}): string {
  return `${text.surface}-${text.mode}`
}
