import { isJSONObject, type RPCJSONObject, type RPCSender } from '#mcp/json'

/** How much of the document MCP clients can reach: all of it, or the selected layers only. */
export const MCP_TOOL_SCOPES = ['document', 'selection'] as const
export type MCPToolScope = (typeof MCP_TOOL_SCOPES)[number]

/**
 * What a client can call when it sees only the selection: tools that read, by the arguments in
 * which they take layers. The app checks these, and refuses a layer outside the selection.
 */
const READS_LAYERS_FROM = {
  id: ['get_node', 'describe'],
  ids: ['describe', 'export_image'],
  root_id: ['get_page_tree', 'find_nodes'],
  nodeId: ['get_metadata', 'get_variable_defs']
}

/** The tools of selection scope, each with the arguments that name the layers it reads. */
export const SELECTION_SCOPE_TOOLS: Readonly<Record<string, readonly string[]>> = (() => {
  const tools: Record<string, string[]> = { get_selection: [] }
  for (const [argument, names] of Object.entries(READS_LAYERS_FROM)) {
    for (const name of names) (tools[name] ??= []).push(argument)
  }
  return tools
})()

export const isSelectionScopeTool = (name: string): boolean =>
  Object.hasOwn(SELECTION_SCOPE_TOOLS, name)

export function parseToolScope(value = ''): MCPToolScope {
  const wanted = value.trim() || 'document'
  const scope = MCP_TOOL_SCOPES.find((known) => known === wanted)
  if (scope) return scope
  throw new Error('KALKA_MCP_SCOPE must be "document" or "selection"')
}

/** The narrower of the scopes, so a client never offers more than the server it talks to. */
export const narrowestScope = (...scopes: MCPToolScope[]): MCPToolScope =>
  scopes.find((scope) => scope !== 'document') ?? 'document'

/** Why a selection-scoped call cannot write files, such as an export with a `path`. */
export const SELECTION_SCOPE_FILE_OUTPUT_ERROR =
  'Writing files is unavailable while Kalka shares only the selection; omit path'

/** Besides calls of the tools above, the app may always hear that a session has ended. */
const SESSION_NOTICE = 'agent_session_closed'

/**
 * Keeps what is sent to the app within the scope. For selection scope, that leaves session notices
 * and the tools above, each call stamped with the scope whatever the client wrote. So neither
 * `/rpc` nor a client from before a change of scope reaches the document or the settings.
 */
export function scopeRPC(send: RPCSender, scope: MCPToolScope): RPCSender {
  if (scope === 'document') return send
  return async (call) => {
    const { command, args } = call
    if (command === SESSION_NOTICE) return send(call)
    const tool = command === 'tool' && isJSONObject(args) ? args.name : undefined
    if (typeof tool === 'string' && isSelectionScopeTool(tool)) {
      return send({ ...call, args: { ...(args as RPCJSONObject), scope } })
    }
    const wanted = [tool, command].find((name) => typeof name === 'string') ?? ''
    const error = `${wanted} is unavailable while Kalka shares only the selection with MCP clients`
    return { ok: false, error }
  }
}
