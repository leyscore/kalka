// eslint-disable-next-line kalka/no-mixed-case-acronym-identifiers -- Upstream export spelling.
import { toJsonSchema as toJSONSchema } from '@valibot/to-json-schema'
import { orderBy, uniq } from 'es-toolkit/array'
import { omit } from 'es-toolkit/object'
import * as v from 'valibot'

import type { ToolDescriptor } from '#mcp/tool/metadata'

/**
 * How many tools a client is told about. A client reads every listed tool again at each turn, and
 * Kalka has over 160 of them, so an agent on this computer gets a short list: the tools a design
 * needs, one that finds the others, and one that runs them.
 */
export const MCP_TOOL_LISTS = ['short', 'full'] as const
export type MCPToolList = (typeof MCP_TOOL_LISTS)[number]

export function parseToolList(value: string | undefined): MCPToolList {
  const list = value?.trim() || 'short'
  if (list === 'short' || list === 'full') return list
  throw new Error('KALKA_MCP_TOOL_LIST must be "short" or "full"')
}

/**
 * What drawing a screen or changing one takes, as the server's instructions describe it, and what
 * agents called in most of 45 real sessions: the layers, variables and components they start from.
 */
export const SHORT_LIST_TOOLS: ReadonlySet<string> = new Set([
  'get_design_guide',
  'write_html',
  'get_screenshot',
  'batch_update',
  'finish_working_on_nodes',
  'get_selection',
  'get_page_tree',
  'find_nodes',
  'list_variables',
  'get_components',
  'get_html',
  'edit_html',
  'update_styles',
  'delete_node',
  'ask_user',
  'list_documents'
])

/** Finds the tools that are not listed. */
export const FIND_TOOLS: ToolDescriptor = {
  name: 'find_tools',
  description:
    'Find Kalka tools that are not in your list: writing variables and components, design tokens, prototypes, arrows between the screens of a site map, vectors, icons, photos, comments, reviews, pages, files, exports, settings. Returns the best matches with their description and input schema; call one with run_tool.',
  effect: 'read',
  availability: 'default',
  capabilities: [],
  enabled: true
}

/** Runs one of them. It may be any, so a client asks the person as for the strongest one. */
export const RUN_TOOL: ToolDescriptor = {
  name: 'run_tool',
  description:
    'Run a Kalka tool that find_tools returned, by name. Its result is the result of that tool.',
  effect: 'write',
  availability: 'default',
  capabilities: ['document:write', 'filesystem:write', 'network:access'],
  enabled: true
}

/** Said after the server's instructions when only the short list is offered. */
export const SHORT_LIST_INSTRUCTIONS =
  'The tools listed are the ones a design needs. Kalka has many more, for writing variables and components, prototypes, vectors, comments, pages, files and exports: find_tools returns the ones that match a few words, with their input, and run_tool runs one by name.'

export const findToolsInput = {
  query: v.pipe(
    v.string(),
    v.minLength(1),
    v.description('What you want to do in a few words, such as "bind variable", or tool names')
  )
}

export const runToolInput = {
  name: v.pipe(v.string(), v.minLength(1), v.description('The tool, as find_tools names it')),
  arguments: v.optional(
    v.pipe(v.record(v.string(), v.unknown()), v.description('Its arguments, as its input says'))
  )
}

/** How many tools a search returns in full; more names follow without their input. */
const MAX_FOUND = 5
const MAX_MORE = 12

export interface FindableTool {
  descriptor: ToolDescriptor
  input: v.ObjectEntries
}

function wordsOf(text: string): string[] {
  return text.toLowerCase().match(/[a-z0-9]+/g) ?? []
}

/** `variables` and `variable` are the same word here. */
function stem(word: string): string {
  return word.length > 3 ? word.replace(/s$/, '') : word
}

/** A word in the tool's name says more than one in its description. */
function score(tool: FindableTool, query: readonly string[]): number {
  const name = new Set(wordsOf(tool.descriptor.name).map(stem))
  const description = new Set(wordsOf(tool.descriptor.description).map(stem))
  return query.reduce((total, word) => {
    if (name.has(word)) return total + 5
    return description.has(word) ? total + 1 : total
  }, 0)
}

/** The tools that match `query`, best first, with what is needed to call the first ones. */
export function findTools(tools: readonly FindableTool[], query: string) {
  const asked = new Set(query.toLowerCase().match(/[a-z0-9_]+/g))
  const named = tools.filter((tool) => asked.has(tool.descriptor.name))
  const words = uniq(wordsOf(query).map(stem))
  const scored = tools
    .filter((tool) => !named.includes(tool))
    .map((tool) => ({ tool, points: score(tool, words) }))
    .filter(({ points }) => points > 0)
  const ranked = orderBy(scored, ['points'], ['desc']).map(({ tool }) => tool)
  const found = named.length > 0 ? named : ranked.slice(0, MAX_FOUND)
  if (found.length === 0)
    return {
      tools: [],
      note: 'Nothing matches. Every other tool, by name:',
      names: tools.map((tool) => tool.descriptor.name)
    }
  const more = ranked.filter((tool) => !found.includes(tool)).slice(0, MAX_MORE)
  return {
    tools: found.map(({ descriptor: { name, description }, input }) => {
      const schema = toJSONSchema(v.strictObject(input), { errorMode: 'ignore' })
      return { name, description, input: omit(schema, ['$schema']) }
    }),
    ...(more.length > 0 ? { also: more.map((tool) => tool.descriptor.name) } : {})
  }
}
