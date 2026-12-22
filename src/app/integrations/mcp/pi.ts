import { MCP_AGENT_HEADER, MCP_READ_ONLY_HEADER } from '@kalka/core/constants'

import { getAutomationAuthToken, getMCPServerURL } from '@/app/automation/mcp/spawn'

import { BUILT_IN_MCP_SERVER_NAME } from './built-in'
import { mcpConnectionHeaders } from './headers'
import { enabledMCPConnections } from './store'
import type { MCPConnection, MCPHTTPTransport } from './types'

function isHTTPConnection(
  connection: MCPConnection
): connection is MCPConnection & { transport: MCPHTTPTransport } {
  return connection.transport.type === 'streamable-http'
}
export type PiMCPServer = {
  url: string
  headers?: Record<string, string>
  auth: false
}

async function externalPiMCPServer(
  connection: MCPConnection & { transport: MCPHTTPTransport }
): Promise<PiMCPServer> {
  const headers = await mcpConnectionHeaders(connection)
  return {
    url: connection.transport.url,
    ...(Object.keys(headers).length ? { headers } : {}),
    auth: false
  }
}

/** The built-in server's token, once the server that may still wait for an idle app started. */
async function startedAutomationAuthToken(): Promise<string | null> {
  const { ensureMCPRuntime } = await import('@/app/automation/mcp/runtime')
  await ensureMCPRuntime()
  return getAutomationAuthToken()
}

/**
 * The agent header tells the bridge that the calls belong to Pi's chat, not to an outside client.
 */
function builtInHeaders(token: string | null | undefined, readOnly = false) {
  const headers: Record<string, string> = { [MCP_AGENT_HEADER]: 'harness' }
  if (token) headers.Authorization = `Bearer ${token}`
  if (readOnly) headers[MCP_READ_ONLY_HEADER] = '1'
  return headers
}

export async function buildPiMCPServers(options?: {
  authorizationToken?: string | null
  /** Pi looks and changes nothing: no outside server, and only the tools that read. */
  readOnly?: boolean
}): Promise<Record<string, PiMCPServer>> {
  const authorizationToken =
    options && 'authorizationToken' in options
      ? options.authorizationToken
      : await startedAutomationAuthToken()
  const connections = options?.readOnly ? [] : enabledMCPConnections.value
  const entries = await Promise.all(
    // The Pi harness reaches servers by URL; stdio servers stay with Kalka and ACP agents.
    connections
      .filter((connection) => isHTTPConnection(connection))
      .map(async (connection) => [connection.name, await externalPiMCPServer(connection)] as const)
  )
  return {
    ...Object.fromEntries(entries),
    [BUILT_IN_MCP_SERVER_NAME]: {
      url: getMCPServerURL(),
      headers: builtInHeaders(authorizationToken, options?.readOnly),
      auth: false
    }
  }
}
