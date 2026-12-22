/** How the page reaches the development MCP server, and the server the page. */
export interface DevAutomationRoute {
  /** The WebSocket the page connects to. */
  browserURL: string
  /** The page's own origin, which the server lets in. */
  corsOrigin: string
  /** What Portless calls the server; null when it runs on a plain port. */
  portlessServiceName: string | null
  /** Tells the servers of several checkouts apart. */
  runtimeId: string
}

/** A Portless host of the app: a worktree's prefix, the app's name, then the domain. */
const APP_HOST = /^(?<worktree>.*)(?<app>kalka)(?<domain>\..*)$/

/** Without Portless, the server listens on `port` of this machine. */
const localRoute = (port: number, corsOrigin: string): DevAutomationRoute => {
  const [browserURL, runtimeId] = [`ws://127.0.0.1:${port}`, `localhost-${port}`]
  return { browserURL, corsOrigin, runtimeId, portlessServiceName: null }
}

/** With Portless at `portlessURL`, the server is a sibling of the app, named `mcp` before it. */
export function devAutomationRoute(
  portlessURL: string | undefined,
  port: number,
  origin = 'http://localhost:1420'
): DevAutomationRoute {
  if (!portlessURL) return localRoute(port, origin)
  const app = new URL(portlessURL)
  const name = APP_HOST.exec(app.hostname)?.groups
  if (!name) throw new Error(`Unexpected Kalka Portless URL: ${portlessURL}`)

  const portlessServiceName = `mcp.${name.app}`
  const runtimeId = `${name.worktree}${portlessServiceName}${name.domain}`
  const browserURL = `wss://${runtimeId}${app.port && `:${app.port}`}`
  return { browserURL, corsOrigin: app.origin, portlessServiceName, runtimeId }
}
