import { randomUUID } from 'node:crypto'
import process from 'node:process'

import { AUTOMATION_HTTP_PORT } from '@kalka/core/constants'

import { devAutomationRoute } from '../src/app/automation/bridge/portless-route'
import { automationPlugin } from '../src/app/automation/bridge/vite-plugin'

const devAutomationAuthToken = process.env.KALKA_DEV_TOKEN ?? randomUUID()

export function localAutomationToken(command: string): string | null {
  return command === 'serve' ? devAutomationAuthToken : null
}

export function automationCORSOrigin(host: string | undefined): string {
  return host ? `http://${host}:1420` : 'http://localhost:1420'
}

/** The port of the MCP server in development. Those under 1024 are the system's. */
function mcpPort(): number {
  const { KALKA_DEV_MCP_PORT: chosen = AUTOMATION_HTTP_PORT } = process.env
  const port = Number(chosen)
  if (Number.isInteger(port) && port >= 1024 && port <= 65535) return port
  throw new Error(`KALKA_DEV_MCP_PORT is ${chosen}; it takes a whole number from 1024 to 65535`)
}

/** Where the app is served in development, as a browser writes an origin: no path, no slash. */
function appOrigin(host: string | undefined): string {
  const { KALKA_DEV_ORIGIN: chosen = automationCORSOrigin(host) } = process.env
  if (/^https?:/.test(chosen) && new URL(chosen).origin === chosen) return chosen
  throw new Error(`KALKA_DEV_ORIGIN is ${chosen}; it takes an origin such as http://localhost:1420`)
}

export function localAutomationRoute(host: string | undefined) {
  const httpPort = mcpPort()
  return { ...devAutomationRoute(process.env.PORTLESS_URL, httpPort, appOrigin(host)), httpPort }
}

export function kalkaAutomationPlugin(command: string, host: string | undefined) {
  return automationPlugin(localAutomationToken(command), localAutomationRoute(host))
}
