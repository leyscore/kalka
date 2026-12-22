import type { McpServer } from '@agentclientprotocol/sdk'
import { compact } from 'es-toolkit'

import { getMCPServerURL } from '@/app/automation/mcp/spawn'
import { call } from '@/app/platform/tauri/bridge'

import { BUILT_IN_MCP_SERVER_NAME, builtInMCPHeaders, type BuiltInMCPAccess } from './built-in'
import { isStdioConnection, stdioServerSpec } from './environment'
import { mcpConnectionHeaders } from './headers'
import { enabledMCPConnections } from './store'
import type { MCPConnection } from './types'

/** Headers, or an environment, in the form ACP lists them. */
const listed = (values: Record<string, string>) =>
  Object.entries(values).map(([name, value]) => ({ name, value }))

export function builtInMCPServer(access: BuiltInMCPAccess): McpServer {
  return {
    type: 'http',
    name: BUILT_IN_MCP_SERVER_NAME,
    url: getMCPServerURL(),
    headers: listed(builtInMCPHeaders('acp', access))
  }
}

async function externalMCPServer(connection: MCPConnection): Promise<McpServer | null> {
  if (isStdioConnection(connection)) {
    // The agent starts the server itself; the person allows the command line first, as when
    // Kalka starts it.
    const spec = await stdioServerSpec(connection)
    const allowed = await call<boolean>('mcpStdio.approve', spec).catch(() => false)
    if (!allowed) return null
    return {
      name: connection.name,
      command: spec.command,
      args: spec.args,
      env: listed(spec.env)
    }
  }
  const { transport } = connection
  if (transport.type !== 'streamable-http') return null
  const headers = listed(await mcpConnectionHeaders(connection))
  return { type: 'http', name: connection.name, url: transport.url, headers }
}

export async function buildACPMCPServers(options: BuiltInMCPAccess): Promise<McpServer[]> {
  if (options.readOnly) return [builtInMCPServer(options)]
  const external = await Promise.all(enabledMCPConnections.value.map(externalMCPServer))
  return [builtInMCPServer(options), ...compact(external)]
}
