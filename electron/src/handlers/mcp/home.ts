import { homedir } from 'node:os'
import { join } from 'node:path'

import { EDITION, type Edition } from '../../edition'

/** Where an app's MCP server listens and leaves its files, when not in the usual place. */
export interface MCPHome {
  port: number
  folder: string
}

/**
 * Kalka Experimental has a server of its own: a server serves one app, so with one between them,
 * an agent at work in Kalka would find itself writing into the other app. Kalka has the default
 * port and folder, which clients look in when nothing tells them otherwise.
 */
export const mcpHome = (edition: Edition): MCPHome | null =>
  edition === 'experimental' ? { port: 7601, folder: join(homedir(), '.kalka-experimental') } : null

export const MCP_HOME = mcpHome(EDITION)

/** What a client's bridge needs to find the server. */
export const bridgeVariables = (home = MCP_HOME): Record<string, string> =>
  home ? { KALKA_MCP_DISCOVERY_PATH: join(home.folder, 'mcp.json') } : {}

/** What the server needs to settle there. Windows has no Unix sockets. */
export function serverVariables(home = MCP_HOME): Record<string, string> {
  if (!home) return {}
  const socket = process.platform !== 'win32' && { KALKA_MCP_SOCKET: join(home.folder, 'mcp.sock') }
  return { ...bridgeVariables(home), ...socket, PORT: `${home.port}` }
}
