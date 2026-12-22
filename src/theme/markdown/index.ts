import { tv } from 'tailwind-variants'

/** How much room a reply takes: `compact` in the chat's panel, `comfortable` on a page of its own. */
export type MarkdownDensity = 'comfortable' | 'compact'

/** The hooks of `markdown.css`, which holds the style of everything the renderer draws. */
export const markdownTheme = tv({ slots: { markdown: 'markdown-content', root: 'markdown-root' } })
