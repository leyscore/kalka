import { agentDiscovery } from './discovery'

/** What an agent chat needs before it can start, each fixed by guided setup. */
export type AgentSetupProblem =
  | 'companion-missing'
  | 'companion-outdated'
  | 'mcp-outdated'
  | 'pi-sign-in'
  | 'pi-model'

/** A chat that cannot start until setup is finished; the chat names the fix. */
export class AgentSetupError extends Error {
  override readonly name = 'AgentSetupError'

  constructor(readonly problem: AgentSetupProblem) {
    super(`Agent setup is incomplete: ${problem}`)
  }
}

type Discovery = Pick<
  typeof agentDiscovery,
  | 'supported'
  | 'refresh'
  | 'error'
  | 'harnessAvailable'
  | 'harnessOutdated'
  | 'canvasBridgeOutdated'
>

function setupProblem(agent: 'acp' | 'pi', found: Discovery): AgentSetupProblem | null {
  if (agent === 'pi') {
    if (!found.harnessAvailable.value) return 'companion-missing'
    if (found.harnessOutdated.value) return 'companion-outdated'
  }
  return found.canvasBridgeOutdated.value ? 'mcp-outdated' : null
}

/**
 * Checks the companions an agent chat starts, so a missing or mismatched one fails with a fix
 * instead of an opaque process error. A failed lookup does not block the chat.
 */
export async function assertAgentReady(
  agent: 'acp' | 'pi',
  discovery: Discovery = agentDiscovery
): Promise<void> {
  if (!discovery.supported) return
  await discovery.refresh(true)
  if (discovery.error.value === 'lookup') return
  const problem = setupProblem(agent, discovery)
  if (problem) throw new AgentSetupError(problem)
}
