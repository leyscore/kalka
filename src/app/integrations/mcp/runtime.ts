import type { McpServer } from '@agentclientprotocol/sdk'
import { compact } from 'es-toolkit'

import { MCP_AGENT_HEADER, MCP_READ_ONLY_HEADER } from '@kalka/core/constants'

import { getMCPServerURL } from '@/app/automation/mcp/spawn'
import { call } from '@/app/platform/tauri/bridge'

import { BUILT_IN_MCP_SERVER_NAME } from './built-in'
import { isStdioConnection, stdioServerSpec } from './environment'
import { mcpConnectionHeaders } from './headers'
import { enabledMCPConnections } from './store'
import type { MCPConnection } from './types'
export type BuiltInMCPServerOptions = {
  authorizationToken: string | null
  /** The agent looks and changes nothing: no outside server, and only the tools that read. */
  readOnly?: boolean
}

export function builtInMCPServer(options: BuiltInMCPServerOptions): McpServer {
  return {
    type: 'http',
    name: BUILT_IN_MCP_SERVER_NAME,
    url: getMCPServerURL(),
    // Tells the bridge that the calls belong to a coding agent's chat, not to an outside client.
    headers: [
      { name: MCP_AGENT_HEADER, value: 'acp' },
      ...(options.readOnly ? [{ name: MCP_READ_ONLY_HEADER, value: '1' }] : []),
      ...(options.authorizationToken
        ? [{ name: 'Authorization', value: `Bearer ${options.authorizationToken}` }]
        : [])
    ]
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
      env: Object.entries(spec.env).map(([name, value]) => ({ name, value }))
    }
  }
  const { transport } = connection
  if (transport.type !== 'streamable-http') return null
  const headers = await mcpConnectionHeaders(connection)
  return {
    type: 'http',
    name: connection.name,
    url: transport.url,
    headers: Object.entries(headers).map(([name, value]) => ({ name, value }))
  }
}

export async function buildACPMCPServers(options: BuiltInMCPServerOptions): Promise<McpServer[]> {
  if (options.readOnly) return [builtInMCPServer(options)]
  const external = await Promise.all(enabledMCPConnections.value.map(externalMCPServer))
  return [builtInMCPServer(options), ...compact(external)]
}
