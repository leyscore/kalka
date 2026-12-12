import type { McpServer } from '@agentclientprotocol/sdk'

import { BUILT_IN_MCP_SERVER_NAME } from '@/app/integrations/mcp/built-in'

/**
 * The name Codex lists Kalka's own server under in an in-app chat. A person's Codex may already
 * call the hosted Kalka connector `kalka`, and Codex then drops the server Kalka sends under that
 * name and routes every call through the hosted one.
 */
export const CODEX_BUILT_IN_SERVER_NAME = 'kalka_app'

/** How Kalka starts Codex: the environment of its ACP adapter and the servers it sends over ACP. */
export interface CodexLaunch {
  env: Record<string, string>
  mcpServers: McpServer[]
}

function isBuiltIn(server: McpServer): server is Extract<McpServer, { type: 'http' }> {
  return 'type' in server && server.type === 'http' && server.name === BUILT_IN_MCP_SERVER_NAME
}

/**
 * Hands Kalka's own server to Codex through its config instead of ACP, so its tools run without
 * an approval each. Codex otherwise asks before every tool that changes the document, and with
 * Auto-review on, each question is a model call of two to three seconds before the edit lands:
 * about a third of the time a page took. Every change these tools make stays in Kalka's undo
 * history. Only a config entry can carry `default_tools_approval_mode`; the adapter rebuilds the
 * entries it receives over ACP from their URL and headers.
 */
export function codexLaunch(servers: McpServer[]): CodexLaunch {
  const builtIn = servers.find(isBuiltIn)
  if (!builtIn) return { env: {}, mcpServers: servers }
  const config = {
    mcp_servers: {
      [CODEX_BUILT_IN_SERVER_NAME]: {
        url: builtIn.url,
        http_headers: Object.fromEntries(builtIn.headers.map(({ name, value }) => [name, value])),
        default_tools_approval_mode: 'approve'
      }
    }
  }
  return {
    env: { CODEX_CONFIG: JSON.stringify(config) },
    mcpServers: servers.filter((server) => server !== builtIn)
  }
}
