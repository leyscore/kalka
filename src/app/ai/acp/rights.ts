import type {
  PermissionOptionKind,
  RequestPermissionRequest,
  SessionMode
} from '@agentclientprotocol/sdk'

import type { ACPAgentID } from '@kalka/core/constants'

import type { AgentRights } from '@/app/ai/rights/tools'
import type { AgentAccess } from '@/app/settings/preferences/choices'

/**
 * The mode each agent works in for what the person allows, by the names its adapter gives its
 * modes. Where the agent only looks it starts from the mode that asks, and Kalka says no.
 */
const MODES: Record<ACPAgentID, Record<AgentAccess, string>> = {
  'claude-code': { read: 'default', ask: 'default', auto: 'auto', full: 'bypassPermissions' },
  codex: { read: 'read-only', ask: 'read-only', auto: 'agent', full: 'agent-full-access' },
  'gemini-cli': { read: 'default', ask: 'default', auto: 'autoEdit', full: 'yolo' }
}

/**
 * The mode to put a new session in, or null when this version of the agent does not offer it: it
 * then keeps its own, and `standingAnswer` still speaks for the person.
 */
export function sessionModeFor(
  agent: ACPAgentID,
  access: AgentAccess,
  offered: readonly SessionMode[]
): string | null {
  const wanted = MODES[agent][access]
  return offered.some(({ id }) => id === wanted) ? wanted : null
}

/** What an agent may still ask for where it only looks. */
const LOOKING = new Set(['read', 'search', 'think'])

/** What the person's choices already answer to an agent's question, or null to ask them. */
function verdict({ toolCall }: RequestPermissionRequest, { access, web }: AgentRights) {
  if (toolCall.kind === 'fetch' && web !== 'ask') return web === 'on' ? 'allow' : 'reject'
  if (access === 'full' && toolCall.kind !== 'fetch') return 'allow'
  if (access !== 'read' || toolCall.kind === 'fetch') return null
  return toolCall.kind && LOOKING.has(toolCall.kind) ? null : 'reject'
}

/**
 * The option that answers for the person, or null to ask them. It takes the answer for this time
 * only when the agent has one, so nothing outlasts a change of mind.
 */
export function standingAnswer(
  request: RequestPermissionRequest,
  rights: AgentRights
): string | null {
  const said = verdict(request, rights)
  if (!said) return null
  const kinds: PermissionOptionKind[] = [`${said}_once`, `${said}_always`]
  const options = kinds.flatMap((kind) => request.options.filter((option) => option.kind === kind))
  return options.at(0)?.optionId ?? null
}
