import { shallowRef } from 'vue'

import { answerFailed, calledTool, type RelayRequest, type RelayResponse } from './protocol'

/**
 * What remote agents did since Kalka opened: each tool they called, by whom, and whether it
 * worked. Kept in memory only, for Settings › MCP; the canvas already shows an agent at work.
 */

export interface RemoteActivityEntry {
  id: number
  at: number
  /** The name the member allowed the agent under, when the server says it. */
  agent: string | null
  tool: string
  failed: boolean
}

/** How many entries the log keeps, newest first. */
export const REMOTE_ACTIVITY_LIMIT = 50

export const remoteActivity = shallowRef<readonly RemoteActivityEntry[]>([])
/** The last request any remote agent sent, tool call or not, to say one is at work. */
export const remoteLastRequest = shallowRef<{ at: number; agent: string | null } | null>(null)

let nextId = 1

export function recordRemoteRequest(
  request: RelayRequest,
  response: RelayResponse | null,
  now = Date.now()
): void {
  if (request.path !== '/mcp') return
  const agent = request.agent?.name ?? null
  remoteLastRequest.value = { at: now, agent }
  const tool = request.method === 'POST' ? calledTool(request.body) : null
  if (!tool) return
  const entry: RemoteActivityEntry = {
    id: nextId++,
    at: now,
    agent,
    tool,
    failed: response === null || answerFailed(response)
  }
  remoteActivity.value = [entry, ...remoteActivity.value].slice(0, REMOTE_ACTIVITY_LIMIT)
}

export function clearRemoteActivity(): void {
  remoteActivity.value = []
  remoteLastRequest.value = null
}
