import { promiseTimeout } from '@vueuse/core'
import * as v from 'valibot'

import { AUTOMATION_HTTP_PORT } from '@kalka/core/constants'
import { parseToolDescriptor, type ToolDescriptor } from '@kalka/mcp/tools'

import { APP_VERSION } from '@/app/runtime/version'

import { access } from './access'
import { mcpFailure, type MCPFailure } from './failure'

const PROBE_TIMEOUT_MS = 1000

const SERVER_URL = import.meta.env.DEV
  ? __KALKA_LOCAL_AUTOMATION_HTTP_URL__
  : `http://127.0.0.1:${AUTOMATION_HTTP_PORT}`

export const HEALTH_URL = `${SERVER_URL}/health`

/** The address MCP clients connect to. */
export const getMCPServerURL = (): string => `${SERVER_URL}/mcp`

const toolDescriptor = v.pipe(
  v.unknown(),
  v.transform(parseToolDescriptor),
  v.custom<ToolDescriptor>((descriptor) => descriptor !== null)
)

const automationHealth = v.object({
  /** `no_app` is a server that runs with no page of Kalka connected to it. */
  status: v.picklist(['ok', 'no_app']),
  version: v.optional(v.string()),
  /** How to update a server that does not go with this app. */
  installCommand: v.optional(v.string()),
  authRequired: v.optional(v.boolean()),
  /** Where the server says it left its token; anyone can ask, so see `./discovery`. */
  discoveryPath: v.optional(v.string()),
  tools: v.optional(v.array(toolDescriptor))
})

/** What a running server says about itself. */
export type AutomationHealth = v.InferOutput<typeof automationHealth>

const askHealth = (query = '', headers: HeadersInit = {}) =>
  fetch(HEALTH_URL + query, { headers, signal: AbortSignal.timeout(PROBE_TIMEOUT_MS) })

async function probe(query: string, headers: HeadersInit): Promise<AutomationHealth | MCPFailure> {
  const response = await askHealth(query, headers)
  const { ok, status } = response
  const health = v.safeParse(automationHealth, ok ? await response.json() : null)
  if (health.success) return health.output
  // Our server refuses a token it did not give; any other answer comes from something else.
  const refused = status === 401 || status === 403
  return mcpFailure(refused ? 'rejected' : 'malformed', `HTTP ${status}`)
}

let failure: MCPFailure | null = null

/** Why the last health check found no server. */
export const getAutomationHealthFailure = (): MCPFailure | null => failure

/** What the server says of itself, with its tools when asked, or `null` when it is not there. */
export async function readAutomationHealth(
  authToken = access.token,
  includeTools = false
): Promise<AutomationHealth | null> {
  const headers: HeadersInit = authToken ? { Authorization: `Bearer ${authToken}` } : {}
  const answer = await probe(includeTools ? '' : '?tools=0', headers).catch(() =>
    mcpFailure('unreachable', SERVER_URL)
  )
  const isHealthy = 'status' in answer
  failure = isHealthy ? null : answer
  return isHealthy ? answer : null
}

/** Waits `delayMs` before each of at most `checks` health checks, up to the first that answers. */
export async function untilServerAnswers(
  authToken: string | null,
  checks: number,
  delayMs: number
): Promise<AutomationHealth | null> {
  let health: AutomationHealth | null = null
  for (let left = checks; left > 0 && !health; left--) {
    await promiseTimeout(delayMs)
    health = await readAutomationHealth(authToken)
  }
  return health
}

/** Whether anything answers HTTP on the server's port, whatever it says. */
export const portAnswers = (): Promise<boolean> =>
  askHealth().then(
    () => true,
    () => false
  )

/** The part of a version two builds share when they work together, such as `0.2` of `0.2.1`. */
const releaseLine = (version = '') => /^\d+\.\d+/.exec(version)?.[0]

/** Throws, with how to update it, when the running server does not go with this app. */
export function assertCompatibleServer({ version, installCommand }: AutomationHealth): void {
  const wanted = releaseLine(APP_VERSION)
  if (!wanted || releaseLine(version) === wanted) return
  const update = installCommand
    ? `Run: ${installCommand}`
    : `Update the global @kalka/mcp package to v${APP_VERSION} with your package manager`
  const mismatch = [
    `Kalka desktop v${APP_VERSION} requires @kalka/mcp v${wanted}.x (major.minor compatibility),`,
    `but the running MCP server is ${version ? `v${version}` : 'an older version'}.`,
    `${update}, then restart Kalka.`
  ]
  throw new Error(mismatch.join(' '))
}
