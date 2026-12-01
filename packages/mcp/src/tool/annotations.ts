import type { ToolAnnotations } from '@modelcontextprotocol/server'

import type { ToolDescriptor } from '#mcp/tool/metadata'

/**
 * Words a tool's title spells with their product casing; the rest of the title is sentence case.
 */
const TITLE_WORDS: Readonly<Record<string, string>> = {
  css: 'CSS',
  html: 'HTML',
  jsx: 'JSX',
  pdf: 'PDF',
  svg: 'SVG',
  figma: 'Figma',
  unsplash: 'Unsplash',
  pexels: 'Pexels'
}

/** A tool's title, from its name: `get_page_tree` is "Get page tree". */
export function toolTitle(name: string): string {
  const words = name.split('_').map((word) => TITLE_WORDS[word] ?? word)
  const [first = '', ...rest] = words
  return [first.charAt(0).toUpperCase() + first.slice(1), ...rest].join(' ')
}

/**
 * Tools that change the document only by adding to it, or that move the editor without changing
 * anything already there: a client need not ask before each call. Every other change may
 * overwrite or remove something, and Kalka's undo is the way back.
 */
const ADDITIVE =
  /^(create_|add_|insert_|import_|clone_node$|new_document$|open_file$|activate_document$|switch_page$|select_nodes$|viewport_|reply_to_comment$|finish_working_on_nodes$)/

/**
 * The standard MCP hints, each stated: directories that list Kalka (Claude's connectors,
 * ChatGPT's plugins) require all of them on every tool, with a title.
 */
export function toolAnnotations(
  descriptor: Pick<ToolDescriptor, 'name' | 'effect' | 'capabilities'>
): ToolAnnotations {
  const readOnly = descriptor.effect === 'read'
  return {
    title: toolTitle(descriptor.name),
    readOnlyHint: readOnly,
    destructiveHint: !readOnly && !ADDITIVE.test(descriptor.name),
    // Reaching past the member's documents: the network (icons, stock photos), or code they run.
    openWorldHint: descriptor.capabilities.some(
      (capability) => capability === 'network:access' || capability === 'code:execute'
    )
  }
}
