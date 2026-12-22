export type MarkdownSurface = 'message' | 'reasoning'

export interface MarkdownRenderOptions {
  mode: 'static' | 'streaming'
  surface: MarkdownSurface
}

/** One parser per surface while its text streams, and a fresh one once the text has settled. */
export function markdownRenderKey({ mode, surface }: MarkdownRenderOptions): string {
  return `${surface}-${mode}`
}
