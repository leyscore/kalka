import { AUTOMATION_HTTP_PORT } from '@kalka/core/constants'

/** Kalka Experimental's own port and folder; see `electron/src/handlers/mcp/home.ts`. */
const home = 'window' in globalThis ? globalThis.window.kalkaNative?.mcpHome : null

export const MCP_PORT = home?.port ?? AUTOMATION_HTTP_PORT

/** The folder of the server's files, when it is not the usual one under the user's home. */
export const MCP_FOLDER = home?.folder ?? null

export const SERVER_URL = import.meta.env.DEV
  ? __KALKA_LOCAL_AUTOMATION_HTTP_URL__
  : `http://127.0.0.1:${MCP_PORT}`

export const HEALTH_URL = `${SERVER_URL}/health`

/** The WebSocket the page takes calls over. */
export const BRIDGE_URL = import.meta.env.DEV
  ? __KALKA_LOCAL_AUTOMATION_URL__
  : `ws://127.0.0.1:${MCP_PORT}`

/** The address MCP clients connect to. */
export const getMCPServerURL = (): string => `${SERVER_URL}/mcp`
