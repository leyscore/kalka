import { getAutomationAuthToken, getMCPServerURL } from '@/app/automation/mcp/spawn'

import { BUILT_IN_MCP_SERVER_NAME, builtInMCPHeaders, type BuiltInMCPAccess } from './built-in'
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

/** The servers Pi may use, by name: Kalka's own, and the enabled ones it can reach by URL. */
export async function buildPiMCPServers(
  access: BuiltInMCPAccess = {}
): Promise<Record<string, PiMCPServer>> {
  // A given token counts even when it is empty: only a caller that names none has it looked up.
  const token =
    'authorizationToken' in access ? access.authorizationToken : await startedAutomationAuthToken()
  // Stdio servers stay with Kalka and ACP agents.
  const outside = access.readOnly ? [] : enabledMCPConnections.value.filter(isHTTPConnection)
  const servers = await Promise.all(outside.map(externalPiMCPServer))
  return {
    ...Object.fromEntries(outside.map(({ name }, index) => [name, servers[index]])),
    [BUILT_IN_MCP_SERVER_NAME]: {
      url: getMCPServerURL(),
      headers: builtInMCPHeaders('harness', { ...access, authorizationToken: token }),
      auth: false
    }
  }
}
