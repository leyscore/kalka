import * as v from 'valibot'

import type { ACPAgentID } from '@kalka/core/constants'

/** Agents whose own program failed to start: the adapter's copy runs until Kalka restarts. */
const refused = new Set<ACPAgentID>()

const Variables = v.record(v.string(), v.string())

async function newerProgram(agent: ACPAgentID): Promise<Record<string, string>> {
  const { invoke } = await import('@tauri-apps/api/core')
  return v.parse(Variables, await invoke<unknown>('newer_agent_program', { agent }))
}

/**
 * The variables that have an adapter run the person's own Claude Code or Codex when that one is
 * newer, since it is the one that knows the latest models. Nothing is installed; without them,
 * the adapter runs the copy it came with.
 */
export async function ownProgram(agent: ACPAgentID): Promise<Record<string, string>> {
  if (agent === 'gemini-cli' || refused.has(agent)) return {}
  return newerProgram(agent).catch(() => ({}))
}

/** The session did not start on the person's own program: the next ones do without. */
export function refuseOwnProgram(agent: ACPAgentID): void {
  refused.add(agent)
}
