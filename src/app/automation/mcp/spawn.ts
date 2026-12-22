import { noop } from '@vueuse/core'

import { serializeDisabledTools } from '@kalka/mcp/tools'
import { randomHex } from '@kalka/scene-graph/random'

import { disabledForRuntime } from '@/app/automation/tool-access/runtime'
import { isTauri } from '@/app/tauri/env'

import { access, DEV_TOKEN } from './access'
import { HEALTH_URL, MCP_PORT } from './address'
import { DEV_MCP_RESTART_PATH, type DevMCPConfiguration } from './dev-control'
import {
  assertFileWritten,
  discoveredToken,
  homeFolder,
  serverLeftFile,
  tokenFor
} from './discovery'
import {
  classifySpawnFailure,
  failureFromStartupOutput,
  mcpFailure,
  MCP_INSTALL_TARGET,
  MCPStartupError,
  portInUseFailure,
  type MCPFailure
} from './failure'
import {
  assertCompatibleServer,
  portAnswers,
  readAutomationHealth,
  untilServerAnswers,
  type AutomationHealth
} from './health'
import {
  disabledMCPTools,
  mcpAuthenticationEnabled,
  mcpRootDirectory,
  mcpScope
} from './preferences'
import { endsWithin, runServer, type ServerProcess } from './process'

export { getMCPServerURL } from './address'
export { getAutomationHealthFailure, readAutomationHealth } from './health'
export type { AutomationHealth } from './health'

/** A server the app can use, whether it started it or found it running. */
export interface AutomationServerHandle {
  authToken: string | null
  /** Whether this app started the server, and so ends it with `disconnect`. */
  managed: boolean
  /** Whether a server found running is still there, taking this token. */
  isThere?: () => Promise<boolean>
  disconnect: () => void | Promise<void>
}

/** The waits while a server comes up; tests shorten them. */
export interface MCPStartupTiming {
  /** How long to watch for it ending at once, before its first health check. */
  earlyExitMs: number
  /** The wait before each health check; short, to find it as soon as it is up. */
  healthPollMs: number
}

const STARTUP_TIMING: MCPStartupTiming = { earlyExitMs: 100, healthPollMs: 100 }
const STARTUP_CHECKS = 50

/**
 * How long a started server lives with no page connected. A page that reloads is back sooner; an
 * app that crashed never is, and its server must not hold the port for good.
 */
const ALONE_TIMEOUT_MS = 30_000

/** Why the last start did not work, for Settings to say. */
export const getAutomationStartupFailure = (): MCPFailure | null =>
  access.startError && classifySpawnFailure(access.startError)

/** The token for the running server; throws with what is wrong when there is none to use. */
export async function getAutomationAuthToken(): Promise<string | null> {
  if (access.token) return access.token
  const health = await readAutomationHealth()
  if (!health) {
    const unreachable =
      'MCP server is not reachable. Ensure the desktop app is running and the MCP server has started.'
    throw access.startError ?? new Error(unreachable)
  }
  const token = await tokenFor(health)
  if (!token) await assertFileWritten(health)
  return (access.token = token)
}

/** Has the development server run MCP as the preferences say. */
async function configureDevServer(): Promise<AutomationServerHandle> {
  if (!DEV_TOKEN) throw new Error('MCP development control token is unavailable')
  const wanted: DevMCPConfiguration = {
    scope: mcpScope(),
    rootDirectory: mcpRootDirectory.value,
    disabledTools: [...disabledMCPTools.value],
    authenticationEnabled: mcpAuthenticationEnabled.value
  }
  const headers = { Authorization: `Bearer ${DEV_TOKEN}`, 'Content-Type': 'application/json' }
  const body = JSON.stringify(wanted)
  const { ok, status } = await fetch(DEV_MCP_RESTART_PATH, { method: 'POST', headers, body })
  if (!ok) {
    const message = `Failed to configure development MCP server (${status})`
    throw new MCPStartupError(message, mcpFailure('unknown', `HTTP ${status}`))
  }

  const authToken = wanted.authenticationEnabled ? DEV_TOKEN : null
  if (!(await untilServerAnswers(authToken, 10, 250))) {
    const message = 'Development MCP server did not become healthy'
    throw new MCPStartupError(message, mcpFailure('timeout', HEALTH_URL))
  }
  access.token = authToken
  return { authToken, managed: true, disconnect: noop }
}

/** Drops a token whose server is gone, unless that of another server took its place since. */
function forgetToken(token: string | null): void {
  if (access.token === token) access.token = null
}

/**
 * Whether the server found with `token` still runs. One started in its place has another token,
 * unless it takes none; it is not known yet while the new server has still to write it.
 */
async function isServerThere(token: string | null): Promise<boolean> {
  const health = await readAutomationHealth(token)
  if (!health) return false
  const current = await discoveredToken(health)
  return current === token || (!current && health.authRequired === true)
}

/** A server that already runs, such as one another window started. */
async function runningServer(): Promise<AutomationServerHandle | null> {
  const health = (await serverLeftFile()) && (await readAutomationHealth())
  if (!health) return null
  const authToken = await tokenFor(health)
  access.token = authToken
  // The next server there has another token, and would refuse this one.
  const disconnect = () => forgetToken(authToken)
  return { authToken, managed: false, disconnect, isThere: () => isServerThere(authToken) }
}

/** Throws, with where the app looked, when the server is not on this computer. */
async function assertInstalled(): Promise<void> {
  const { invoke } = await import('@tauri-apps/api/core')
  const found = await invoke<{ available: boolean; searched: string[] }>('mcp_lookup')
  if (found.available) return
  throw new MCPStartupError(
    `MCP automation is not installed. Install ${MCP_INSTALL_TARGET} globally with your package manager, then restart Kalka.`,
    mcpFailure('not-installed', found.searched.join(', '))
  )
}

/** Files are read and written under the chosen folder, or home: the app's own is read-only. */
const filesFolder = async () => mcpRootDirectory.value.trim() || homeFolder()

const serverVariables = async (authToken: string | null) => ({
  PORT: `${MCP_PORT}`,
  KALKA_MCP_TCP: '1',
  KALKA_MCP_AUTH_TOKEN: authToken ?? '',
  KALKA_MCP_CORS_ORIGIN: window.location.origin,
  KALKA_MCP_APP_TIMEOUT_MS: `${ALONE_TIMEOUT_MS}`,
  KALKA_MCP_ROOT: await filesFolder(),
  KALKA_MCP_SCOPE: mcpScope(),
  KALKA_MCP_DISABLED_TOOLS: serializeDisabledTools(disabledForRuntime(disabledMCPTools.value))
})

/** `message` with what the server printed, if anything. */
const withOutput = (message: string, output: string) => message + (output ? `: ${output}` : '.')

/** Throws when the server ends as soon as it starts. */
async function assertStays(server: ServerProcess, watchMs: number): Promise<void> {
  const end = await endsWithin(server, watchMs)
  if (!end) return
  const output = server.output()
  const known = `code=${end.code} signal=${end.signal} ${output}`
  const message = `MCP server exited before startup completed (code ${end.code}, signal ${end.signal})`
  throw new MCPStartupError(
    withOutput(message, output),
    failureFromStartupOutput('exited', known, MCP_PORT)
  )
}

/** Why a server that started never answered its health check. */
async function silence(output: string): Promise<MCPStartupError> {
  // Something else that answers there, such as a development server left running, has the port.
  if (await portAnswers()) {
    const message = `Port ${MCP_PORT} is already in use by another program.`
    return new MCPStartupError(message, portInUseFailure(MCP_PORT))
  }
  return new MCPStartupError(
    withOutput('MCP server did not become healthy within the startup timeout', output),
    failureFromStartupOutput('timeout', output, MCP_PORT)
  )
}

/** The token a server just started takes: the one it left on disk, or else the one it was given. */
async function agreedToken(health: AutomationHealth, given: string | null): Promise<string | null> {
  assertCompatibleServer(health)
  const discovered = await discoveredToken(health)
  return health.authRequired ? (discovered ?? given) : null
}

async function startServer(timing: MCPStartupTiming): Promise<AutomationServerHandle> {
  const given = mcpAuthenticationEnabled.value ? randomHex(32) : null
  const server = await runServer(await serverVariables(given))
  await assertStays(server, timing.earlyExitMs)

  const abandon = () => {
    access.token = null
    return server.end().catch(noop)
  }
  const health = await untilServerAnswers(given, STARTUP_CHECKS, timing.healthPollMs)
  if (!health) {
    await abandon()
    throw await silence(server.output())
  }
  const authToken = await agreedToken(health, given).catch(async (error: unknown) => {
    await abandon()
    throw error
  })

  access.token = authToken
  const forget = () => forgetToken(authToken)
  void server.ended.then(forget)
  const disconnect = () =>
    server
      .end()
      .catch((error: unknown) => console.error('[MCP] Failed to kill server:', error))
      .then(forget)
  return { authToken, managed: true, disconnect }
}

/**
 * Finds the MCP server, or starts it. `null` where there is none to have: in a web app, or when it
 * could not start, which `getAutomationStartupFailure` then explains.
 */
export async function spawnMCPIfNeeded(
  timing = STARTUP_TIMING
): Promise<AutomationServerHandle | null> {
  access.startError = null
  try {
    if (import.meta.env.DEV) return await configureDevServer()
    if (!isTauri()) return null
    const running = await runningServer()
    if (running) return running
    await assertInstalled()
    return await startServer(timing)
  } catch (error) {
    access.startError = error instanceof Error ? error : new Error(String(error))
    return null
  }
}
