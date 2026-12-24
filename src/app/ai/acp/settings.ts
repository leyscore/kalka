import type { ClientSideConnection } from '@agentclientprotocol/sdk'

import { recordFailure } from '@/app/diagnostics'

import { sessionOffer, type AgentChoice, type AgentOffer, type AgentSettingName } from './offer'

/** The model comes first: which efforts there are depends on it. */
const IN_ORDER: readonly AgentSettingName[] = ['model', 'effort']

export interface AgentSettingsOptions {
  connection: Pick<ClientSideConnection, 'setSessionConfigOption' | 'unstable_setSessionModel'>
  sessionId: string
  offer: AgentOffer
  /** What the person wants now. */
  wanted: () => AgentChoice
  /** What the agent offers changed, or where it stands. */
  onOffer?: (offer: AgentOffer) => void
  /** The agent refused a choice and stays where it was. */
  onRefused?: (setting: AgentSettingName) => void
}

export type AgentSettings = ReturnType<typeof createAgentSettings>

/**
 * Keeps one session on the model and effort the person chose. Each choice is asked for once, so
 * a change the agent makes by itself stands until the person chooses again.
 */
export function createAgentSettings({
  connection,
  sessionId,
  offer: offered,
  wanted,
  onOffer,
  onRefused
}: AgentSettingsOptions) {
  let offer = offered
  let asked: AgentChoice = {}
  let last: Promise<void> = Promise.resolve()

  function update(next: AgentOffer): void {
    offer = next
    onOffer?.(next)
  }

  async function set(name: AgentSettingName, value: string): Promise<void> {
    const setting = offer[name]
    if (!setting) return
    if (setting.configId === null) {
      await connection.unstable_setSessionModel({ sessionId, modelId: value })
      update({ ...offer, [name]: { ...setting, current: value } })
      return
    }
    const { configId } = setting
    const answer = await connection.setSessionConfigOption({ sessionId, configId, value })
    update(sessionOffer(answer))
  }

  async function apply(name: AgentSettingName): Promise<void> {
    const value = wanted()[name]
    const setting = offer[name]
    if (value === undefined || value === asked[name] || !setting) return
    // Another model may have the effort this one lacks, so it is not given up.
    if (!setting.options.some((option) => option.value === value)) return
    // Another model starts with an effort of its own.
    asked = name === 'model' ? { model: value } : { ...asked, [name]: value }
    if (setting.current === value) return
    try {
      await set(name, value)
    } catch (error) {
      recordFailure('acp.transport.failed', { operation: 'settings' }, error)
      onRefused?.(name)
    }
  }

  async function applyAll(): Promise<void> {
    for (const name of IN_ORDER) await apply(name)
  }

  onOffer?.(offer)
  return {
    /** The agent says its settings changed. */
    update,
    /** Asks the agent for what the person chose, after what was asked before. */
    apply(): Promise<void> {
      last = last.then(applyAll)
      return last
    }
  }
}
