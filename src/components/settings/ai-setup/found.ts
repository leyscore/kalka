import { ACP_AGENTS, type ACPAgentID } from '@kalka/core/constants'

import type { DetectedAgent } from '@/app/ai/agents/discovery'
import type { AgentSetupState, PiSetupState } from '@/app/ai/agents/setup'

/** What the stories pretend was found on the computer: npm, and none of Kalka's own programs. */
const COMPUTER = {
  supported: true,
  checked: true,
  scanning: false,
  npm: true,
  bridge: false,
  bridgeOutdated: false,
  bridgeCommand: 'npm i -g @kalka/mcp@0.15.1',
  installingBridge: false,
  error: null
}

export function foundAgent(
  id: ACPAgentID,
  status: DetectedAgent['status'],
  others: Partial<AgentSetupState> = {}
): AgentSetupState {
  const definition = ACP_AGENTS.find((agent) => agent.id === id)
  return {
    ...COMPUTER,
    bridgeBundled: false,
    installingAgent: false,
    detected: definition ? { definition, status, cliPath: null, adapterPath: null } : null,
    ...others
  }
}

export function foundPi(others: Partial<PiSetupState> = {}): PiSetupState {
  return {
    ...COMPUTER,
    companion: false,
    companionOutdated: false,
    companionCommand: 'npm i -g @kalka/harness@0.15.1',
    installingCompanion: false,
    defaultModel: null,
    ...others
  }
}
