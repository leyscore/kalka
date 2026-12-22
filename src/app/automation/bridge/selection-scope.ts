import {
  isSelectionScopeTool,
  SELECTION_SCOPE_FILE_OUTPUT_ERROR,
  SELECTION_SCOPE_TOOLS
} from '@kalka/mcp/tools'

import type { EditorStore } from '@/app/editor/active-store'

import type { UnknownRecord } from './target'

/** Tools the scope points at the selection when a call names no nodes. */
const READS_SELECTION_BY_DEFAULT: ReadonlySet<string> = new Set(['describe', 'export_image'])

/** Tools with Figma's `nodeId` that read the selection themselves when a call names no node. */
const READ_SELECTION_THEMSELVES: ReadonlySet<string> = new Set([
  'get_metadata',
  'get_variable_defs'
])

/** Tools that search the selection, through their `within` argument, when a call names no node. */
const SEARCH_WITHIN_SELECTION: ReadonlySet<string> = new Set(['find_nodes'])

/** A node ID as the tools read it: the `1-2` form of Figma links means `1:2`. */
const toNodeId = (id: string) => id.trim().replace(/^(\d+)-(\d+)$/, '$1:$2')

function namedIds(value: unknown): string[] {
  if (typeof value === 'string') return [toNodeId(value)]
  if (Array.isArray(value)) {
    return value.filter((item): item is string => typeof item === 'string').map(toNodeId)
  }
  return []
}

/**
 * A tool call's arguments limited to the user's selection, for an MCP server that shares only the
 * selection: every node the call names must be a selected layer or inside one, `describe` and
 * `export_image` read the selection when they name none, and `find_nodes` then searches only it.
 * Throws when the call reaches further.
 */
export function limitToSelection(
  { graph, state }: EditorStore,
  toolName: string,
  toolArgs: UnknownRecord
): UnknownRecord {
  if (!isSelectionScopeTool(toolName)) {
    throw new Error(`${toolName} is unavailable while Kalka shares only the selection`)
  }
  // The MCP side writes a `path` to disk, which the selection does not extend to.
  if (toolArgs.path !== undefined) throw new Error(SELECTION_SCOPE_FILE_OUTPUT_ERROR)
  const selected = [...state.selectedIds]
  if (selected.length === 0) {
    throw new Error('Nothing is selected in Kalka. Ask the user to select the layers to use.')
  }

  const fields = SELECTION_SCOPE_TOOLS[toolName]
  const named = fields.flatMap((field) => namedIds(toolArgs[field]))
  const outside = named.find((id) => !selected.some((root) => graph.isDescendant(id, root)))
  if (outside !== undefined) {
    throw new Error(`${outside} is outside the selection Kalka shares; use get_selection`)
  }
  return named.length > 0 || fields.length === 0
    ? toolArgs
    : { ...toolArgs, ...wholeSelection(toolName, selected, fields) }
}

/** What a call that names no node gets so that it reads the selection and nothing else. */
function wholeSelection(toolName: string, selected: string[], fields: readonly string[]) {
  if (READ_SELECTION_THEMSELVES.has(toolName)) return {}
  if (SEARCH_WITHIN_SELECTION.has(toolName)) return { within: 'selection' }
  if (READS_SELECTION_BY_DEFAULT.has(toolName)) return { ids: selected }
  throw new Error(`${toolName} needs ${fields.join(' or ')}: a node from get_selection`)
}
