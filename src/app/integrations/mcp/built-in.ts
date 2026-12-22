import { MCP_AGENT_HEADER, MCP_READ_ONLY_HEADER } from '@kalka/core/constants'

/** The name agents see Kalka's own MCP server under. */
export const BUILT_IN_MCP_SERVER_NAME = 'kalka'

/** The name the built-in server had before the app was renamed Kalka. */
const LEGACY_MCP_SERVER_NAME = 'open-pencil'

/** Names a connection cannot take: the built-in server's, and the one it had before the rename. */
export function isReservedMCPConnectionName(name: string): boolean {
  const normalized = name.trim().toLowerCase()
  return normalized === BUILT_IN_MCP_SERVER_NAME || normalized === LEGACY_MCP_SERVER_NAME
}

export interface BuiltInMCPAccess {
  authorizationToken?: string | null
  /** The agent looks and changes nothing: no outside server, and only the tools that read. */
  readOnly?: boolean
}

/**
 * What an agent the app runs sends Kalka's own server. Its calls show as that agent's, by name,
 * rather than as an outside MCP client's.
 */
export function builtInMCPHeaders(
  agent: 'acp' | 'harness',
  { authorizationToken, readOnly }: BuiltInMCPAccess
): Record<string, string> {
  const headers: Record<string, string> = { [MCP_AGENT_HEADER]: agent }
  if (readOnly) headers[MCP_READ_ONLY_HEADER] = '1'
  if (authorizationToken) headers.Authorization = `Bearer ${authorizationToken}`
  return headers
}
