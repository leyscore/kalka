import { agentDiscovery } from './discovery'

/** Everything that keeps an agent chat from starting, in the words the logs get. */
const UNREADY = {
  'companion-missing': 'the program that runs Pi is not installed',
  'companion-outdated': 'the program that runs Pi is from another release',
  'mcp-outdated': 'the MCP server is from another release',
  'pi-sign-in': 'Pi is not signed in',
  'pi-model': 'no model was chosen for Pi'
} as const

export type AgentSetupProblem = keyof typeof UNREADY

/** A chat that waits for guided setup; what the person reads depends on `problem`. */
export class AgentSetupError extends Error {
  override readonly name = 'AgentSetupError'
  readonly problem: AgentSetupProblem

  constructor(problem: AgentSetupProblem) {
    super(`Agent setup is incomplete: ${UNREADY[problem]}`)
    this.problem = problem
  }
}

type Computer = Pick<typeof agentDiscovery, 'supported' | 'refresh' | 'failure' | 'mcp' | 'harness'>

/** A missing MCP server is no reason to stop: the agent can still talk, and says so itself. */
function whatIsMissing(agent: 'acp' | 'pi', { mcp, harness }: Computer): AgentSetupProblem | null {
  if (agent === 'pi' && !harness.value.installed) return 'companion-missing'
  if (agent === 'pi' && harness.value.outdated) return 'companion-outdated'
  return mcp.value.outdated ? 'mcp-outdated' : null
}

/**
 * Looks at the computer again before a chat starts, so a program that would not run fails here,
 * with its fix. When the look itself fails, the chat is given its chance.
 */
export async function assertAgentReady(agent: 'acp' | 'pi', computer: Computer = agentDiscovery) {
  await computer.refresh(true)
  if (!computer.supported || computer.failure.value?.step === 'lookup') return
  const problem = whatIsMissing(agent, computer)
  if (problem) throw new AgentSetupError(problem)
}
