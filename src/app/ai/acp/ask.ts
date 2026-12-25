import type { ContentBlock } from '@agentclientprotocol/sdk'
import { noop } from 'es-toolkit'

import type { ACPAgentDef } from '@kalka/core/constants'

import { AgentExitedError } from '@/app/ai/agents/exited'
import { unlessAborted } from '@/app/runtime/abort'
import type { TauriChild } from '@/app/tauri/process'

import { openACPConnection, startStep, whileRunning } from './connection'
import { agentLaunch } from './launch'
import { ownProgram } from './own-program'
import { sessionModeFor } from './rights'

/**
 * One question to a coding agent, outside any chat: it gets no tools of Kalka's, may change
 * nothing, and is stopped once it has answered. Returns the words of its answer.
 */
export async function askAgent(
  agentDef: ACPAgentDef,
  cwd: string,
  question: ContentBlock[],
  signal: AbortSignal
): Promise<string> {
  let ended = false
  let child: TauriChild | undefined
  let answer = ''
  const destroying = () => ended

  async function ask(): Promise<string> {
    const { env, mcpServers, meta } = agentLaunch(
      agentDef.id,
      [],
      { access: 'read', web: 'off' },
      { ownSkills: false }
    )
    const program = await ownProgram(agentDef.id)
    const { connection, initialized } = await openACPConnection({
      agentDef,
      env: { ...env, ...program },
      client: {
        requestPermission: async () => ({ outcome: { outcome: 'cancelled' } }),
        async sessionUpdate({ update }) {
          if (update.sessionUpdate === 'agent_message_chunk' && update.content.type === 'text')
            answer += update.content.text
        }
      },
      destroying,
      onSpawn(started) {
        child = started
        // Given up on while it was starting.
        if (ended) void started.kill().catch(noop)
      },
      onUnexpectedClose: noop
    })
    if (!child) throw new AgentExitedError()
    return startStep({ agentDef, child, destroying }, async () => {
      const { sessionId, modes } = await whileRunning(
        connection,
        connection.newSession({ cwd, mcpServers, ...(meta && { _meta: meta }) })
      )
      const modeId = sessionModeFor(agentDef.id, 'read', modes?.availableModes ?? [])
      if (modeId && modeId !== modes?.currentModeId)
        await whileRunning(connection, connection.setSessionMode({ sessionId, modeId }))
      const seesImages = initialized.agentCapabilities?.promptCapabilities?.image === true
      const prompt = question.filter(({ type }) => type !== 'image' || seesImages)
      await whileRunning(connection, connection.prompt({ sessionId, prompt }))
      return answer
    })
  }

  try {
    return await unlessAborted(ask(), signal)
  } finally {
    ended = true
    await child?.kill().catch(noop)
  }
}
