import * as v from 'valibot'

import type { ACPAgentID } from '@kalka/core/constants'

/** Set once the person's own Claude Code failed to start: the adapter's runs until Kalka restarts. */
let refused = false

const Program = v.nullable(v.string())

async function newerProgram(): Promise<string | null> {
  const { invoke } = await import('@tauri-apps/api/core')
  return v.parse(Program, await invoke<unknown>('newer_claude_code'))
}

/**
 * Has Claude Code's adapter run the person's own Claude Code when that one is newer, since it is
 * the one that knows the latest models. Nothing is installed; without it, the adapter runs its own.
 */
export async function ownClaudeCode(agent: ACPAgentID): Promise<Record<string, string>> {
  if (agent !== 'claude-code' || refused) return {}
  // Without an answer, the adapter still has its own.
  const program = await newerProgram().catch(() => null)
  return program ? { CLAUDE_CODE_EXECUTABLE: program } : {}
}

/** The session did not start with the person's own Claude Code: the next ones do without. */
export function refuseOwnClaudeCode(): void {
  refused = true
}
