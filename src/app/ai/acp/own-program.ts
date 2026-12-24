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

const ServersOff = v.record(
  v.string(),
  v.union([
    v.strictObject({ url: v.string(), enabled: v.literal(false) }),
    v.strictObject({ command: v.string(), enabled: v.literal(false) })
  ])
)

/** Entries of Codex's configuration that turn off servers of the person's own. */
export type CodexServersOff = v.InferOutput<typeof ServersOff>

/**
 * The person's own connections to Kalka in Codex, turned off: beside the server of this app, Codex
 * tried them first and could work in another document. None for the agents that keep them apart.
 */
export async function otherKalkaServers(agent: ACPAgentID): Promise<CodexServersOff> {
  if (agent !== 'codex') return {}
  const { invoke } = await import('@tauri-apps/api/core')
  return invoke<unknown>('codex_other_kalka')
    .then((servers) => v.parse(ServersOff, servers))
    .catch(() => ({}))
}

/** The session did not start on the person's own program: the next ones do without. */
export function refuseOwnProgram(agent: ACPAgentID): void {
  refused.add(agent)
}
