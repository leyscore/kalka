import { mcpConnectionSettings } from '@/app/integrations/mcp/store'
import type { MCPConnection } from '@/app/integrations/mcp/types'

/** The connections Settings › MCP holds, and nothing else; none when called without any. */
export function setMCPConnections(...connections: MCPConnection[]): void {
  mcpConnectionSettings.value = { version: 1, connections: structuredClone(connections) }
}

/** A connection to an HTTP server that is on and asks for no secret, unless told otherwise. */
export function httpConnection(changes: Partial<MCPConnection> = {}): MCPConnection {
  return {
    id: 'mcp-board',
    name: 'Board',
    enabled: true,
    transport: { type: 'streamable-http', url: 'https://board.example.com/mcp' },
    authentication: { type: 'none' },
    ...changes
  }
}
