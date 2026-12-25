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
 * Tools that change the document only by adding to it, that move the editor without changing
 * anything already there, or that set a review state they can set back: a client need not ask
 * before each call. Every other change may overwrite or remove something, and Kalka's undo is
 * the way back.
 */
const ADDITIVE =
  /^(create_|add_|insert_|import_|clone_node$|new_document$|open_file$|activate_document$|switch_page$|select_nodes$|viewport_|reply_to_comment$|resolve_comment$|set_frame_review$|get_comments$|finish_working_on_nodes$)/

/**
 * Tools that leave the layers alone but change what the people sharing the document see: comment
 * replies and review states. Kalka runs them outside its undo history, yet they are not reads.
 */
const SHARED_CHANGES = new Set(['reply_to_comment', 'resolve_comment', 'set_frame_review'])

/**
 * Reads that leave a trace people see: the comments waiting for an agent show as taken once one
 * has read them. Not a pure read for a directory, though an agent that may only look keeps it.
 */
const TRACED_READS = new Set(['get_comments'])

/** Imports that update what already has the same name, so they can overwrite earlier values. */
const OVERWRITES = new Set(['import_design_tokens'])

/** Tools that wait on the person at the computer, whose answer the agent cannot foresee. */
const ASKS_THE_PERSON = new Set(['ask_user'])

/** Whether an agent that the person lets look, and change nothing, is offered the tool. */
export function isForLooking(descriptor: Pick<ToolDescriptor, 'name' | 'effect'>): boolean {
  return descriptor.effect === 'read' && !SHARED_CHANGES.has(descriptor.name)
}

/**
 * The standard MCP hints, each stated: directories that list Kalka (Claude's connectors,
 * ChatGPT's plugins) require all of them on every tool, with a title.
 */
export function toolAnnotations(
  descriptor: Pick<ToolDescriptor, 'name' | 'effect' | 'capabilities'>,
  /** The server may write the tool's result to a file, replacing one already at that path. */
  options: { writesFiles?: boolean } = {}
): ToolAnnotations {
  const writesFiles = options.writesFiles ?? false
  const readOnly = isForLooking(descriptor) && !TRACED_READS.has(descriptor.name) && !writesFiles
  const additive = ADDITIVE.test(descriptor.name) && !OVERWRITES.has(descriptor.name)
  return {
    title: toolTitle(descriptor.name),
    readOnlyHint: readOnly,
    destructiveHint: !readOnly && (writesFiles || !additive),
    // Reaching past the member's documents: the network (icons, stock photos), code they run,
    // or the person's own answer.
    openWorldHint:
      ASKS_THE_PERSON.has(descriptor.name) ||
      descriptor.capabilities.some(
        (capability) => capability === 'network:access' || capability === 'code:execute'
      )
  }
}
