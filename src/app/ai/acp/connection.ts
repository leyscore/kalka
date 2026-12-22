import {
  ClientSideConnection,
  ndJsonStream,
  PROTOCOL_VERSION,
  type Client,
  type InitializeResponse
} from '@agentclientprotocol/sdk'
import { delay } from 'es-toolkit'

import type { ACPAgentDef } from '@kalka/core/constants'

import { AgentExitedError } from '@/app/ai/agents/exited'
import { recordFailure } from '@/app/diagnostics'
import { errorSummary } from '@/app/runtime/error'
import type { TauriChild } from '@/app/tauri/process'

import { spawnACPProcess } from './process'

function missingCommand(agent: ACPAgentDef | undefined): string {
  if (!agent) return 'ACP agent CLI is not installed.'
  const fix = agent.installCommand
    ? `Install it with: ${agent.installCommand}`
    : 'Install it and restart Kalka.'
  return `"${agent.command}" is not installed. ${fix}`
}

/**
 * A readable message for a failure to reach or run the agent. Agents reject with JSON-RPC
 * error objects, so the message is read from the object, never `String()` of it.
 */
export function formatConnectionError(error: unknown, agent?: ACPAgentDef): string {
  const message = errorSummary(error)
  if (/ECONNREFUSED|fetch failed|Failed to fetch/.test(message)) {
    return 'MCP server is not running. Make sure the editor is open.'
  }
  if (/[Tt]imeout|ETIMEDOUT/.test(message)) return 'MCP server did not respond in time.'
  return /enoent|program not found/i.test(message) ? missingCommand(agent) : message
}

/** Keeps the agent's own error as the cause, so its code still classifies the failure. */
export function startupError(error: unknown, agent: ACPAgentDef): Error {
  recordFailure('acp.transport.failed', { operation: 'start' }, error)
  return new Error(formatConnectionError(error, agent), { cause: error })
}

/** An agent process that answered `initialize`. */
export interface ACPConnection {
  connection: ClientSideConnection
  child: TauriChild
  initialized: InitializeResponse
}

interface ACPConnectionOptions {
  agentDef: ACPAgentDef
  /** Variables the agent starts with, on top of the app's own environment. */
  env?: Record<string, string>
  client: Client
  destroying: () => boolean
  /** The process is up, though the agent has not answered yet. */
  onSpawn?: (child: TauriChild) => void
  onUnexpectedClose: () => void
}

/**
 * A request's answer, or a failure once the agent is gone: the connection itself leaves the
 * requests of an agent that exited waiting forever.
 */
export function whileRunning<T>(
  { closed }: Pick<ClientSideConnection, 'closed'>,
  request: Promise<T>
): Promise<T> {
  const exited = closed.then(async () => {
    // An agent may answer and exit at once; the answer it managed to send counts.
    await delay(0)
    throw new AgentExitedError()
  })
  return Promise.race([request, exited])
}

interface StartingAgent {
  agentDef: ACPAgentDef
  child: TauriChild
  destroying: () => boolean
}

/**
 * Runs the next step of starting an agent whose process is up. A step that fails stops the
 * process, so none is left behind. When the app itself stopped the agent, nothing went wrong.
 */
export async function startStep<T>(
  { agentDef, child, destroying }: StartingAgent,
  step: () => Promise<T>
): Promise<T> {
  try {
    if (destroying()) throw new AgentExitedError()
    return await step()
  } catch (error) {
    await child.kill().catch(() => undefined)
    throw destroying() ? error : startupError(error, agentDef)
  }
}

/** Starts the agent and initializes it; a failure stops the process and records why. */
export async function openACPConnection({
  agentDef,
  client,
  onSpawn,
  ...options
}: ACPConnectionOptions): Promise<ACPConnection> {
  const { id: logId, command, args } = agentDef
  const { child, input, output } = await spawnACPProcess({
    command,
    args,
    logId,
    ...options
  }).catch((error: unknown) => {
    throw startupError(error, agentDef)
  })
  onSpawn?.(child)
  const connection = new ClientSideConnection(() => client, ndJsonStream(input, output))
  const initialized = await startStep({ agentDef, child, destroying: options.destroying }, () =>
    whileRunning(
      connection,
      connection.initialize({ protocolVersion: PROTOCOL_VERSION, clientCapabilities: {} })
    )
  )
  return { connection, child, initialized }
}
