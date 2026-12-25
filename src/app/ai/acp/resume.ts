import type {
  AgentCapabilities,
  ClientSideConnection,
  NewSessionRequest,
  NewSessionResponse
} from '@agentclientprotocol/sdk'

import { AgentExitedError } from '@/app/ai/agents/exited'

import { whileRunning } from './connection'

/** What is kept of a session whose agent was stopped, to go on with it in another process. */
export interface RestingSession {
  sessionId: string
  /** What it had cost so far: agents that give a cost go on counting from there. */
  spent?: number
}

interface OpenSessionOptions {
  connection: Pick<
    ClientSideConnection,
    'closed' | 'newSession' | 'loadSession' | 'unstable_resumeSession'
  >
  capabilities: AgentCapabilities | undefined
  request: NewSessionRequest
  resting: RestingSession | null
}

/** How this agent goes back to a session, or null when it cannot. */
function wayBack({ connection, capabilities }: OpenSessionOptions) {
  if (capabilities?.sessionCapabilities?.resume) {
    return connection.unstable_resumeSession.bind(connection)
  }
  // Loading also replays the whole conversation, which the chat already shows: until the session
  // is open, nothing listens to those updates.
  return capabilities?.loadSession ? connection.loadSession.bind(connection) : null
}

/**
 * Goes back to the `resting` session, where the agent remembers the whole conversation, or opens
 * a new one when there is none or the agent no longer has it.
 */
export async function openSession(
  options: OpenSessionOptions
): Promise<NewSessionResponse & { resumed: boolean }> {
  const { connection, request, resting } = options
  const goBack = resting && wayBack(options)
  if (goBack) {
    const { sessionId } = resting
    try {
      const answer = await whileRunning(connection, goBack({ ...request, sessionId }))
      return { ...answer, sessionId, resumed: true }
    } catch (error) {
      if (error instanceof AgentExitedError) throw error
      console.warn('The agent could not go back to its session, so it starts another.', error)
    }
  }
  return { ...(await whileRunning(connection, connection.newSession(request))), resumed: false }
}
