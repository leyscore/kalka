import { serializeDisabledTools } from '@kalka/mcp/tools'

import type { DevMCPConfiguration } from '@/app/automation/mcp/dev-control'

/** Where a development MCP server is reached, and by which page. */
export interface DevMCPAddress {
  httpPort: number
  corsOrigin: string
  /** Absent where the platform has no Unix sockets. */
  socketPath: string | null
  discoveryPath: string
}

/**
 * The environment of a development MCP server: that of Vite, `inherited`, with the server's own
 * settings. A token or socket set in the shell is for another server, so neither passes through.
 */
export function serverEnvironment(
  inherited: NodeJS.ProcessEnv,
  address: DevMCPAddress,
  configuration: DevMCPConfiguration,
  authToken: string | null
): NodeJS.ProcessEnv {
  const { KALKA_MCP_SOCKET: _socket, ...kept } = inherited
  const { authenticationEnabled, disabledTools, rootDirectory, scope } = configuration
  const access = {
    // Empty turns authentication off, where a missing token would have the server make one.
    AUTH_TOKEN: (authenticationEnabled && authToken) || '',
    DISABLED_TOOLS: serializeDisabledTools(disabledTools),
    ROOT: rootDirectory.trim() || process.cwd(),
    SCOPE: scope
  }
  const transport = {
    TCP: '1',
    CORS_ORIGIN: address.corsOrigin,
    DISCOVERY_PATH: address.discoveryPath,
    ...(address.socketPath && { SOCKET: address.socketPath })
  }
  const settings = Object.entries({ ...access, ...transport })
  return {
    ...kept,
    PORT: `${address.httpPort}`,
    ...Object.fromEntries(settings.map(([name, value]) => [`KALKA_MCP_${name}`, value]))
  }
}
