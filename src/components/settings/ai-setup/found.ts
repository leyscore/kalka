import { ACP_AGENTS, type ACPAgentID } from '@kalka/core/constants'

import type { DetectedAgent } from '@/app/ai/agents/discovery'
import type { AgentSetupState, PiSetupState } from '@/app/ai/agents/setup'

/** One of Kalka's own programs, at the version of the app. */
export const INSTALLED = { installed: true, outdated: false, bundled: false, command: '' }

const missing = (name: string) => ({
  ...INSTALLED,
  installed: false,
  command: `npm i -g @kalka-design/${name}@0.15.1`
})

/** What the stories pretend was found on the computer: npm, and none of Kalka's own programs. */
const COMPUTER = {
  supported: true,
  scanning: false,
  checked: true,
  npm: true,
  mcp: missing('mcp-http'),
  installing: null,
  failure: null
}

export function foundAgent(
  id: ACPAgentID,
  status: DetectedAgent['status'],
  others: Partial<AgentSetupState> = {}
): AgentSetupState {
  const definition = ACP_AGENTS.find((agent) => agent.id === id)
  return { ...COMPUTER, detected: definition ? { definition, status } : null, ...others }
}

export function foundPi(others: Partial<PiSetupState> = {}): PiSetupState {
  return { ...COMPUTER, harness: missing('harness'), defaultModel: null, ...others }
}
