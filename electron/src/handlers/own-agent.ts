import { access, readFile, realpath } from 'node:fs/promises'
import { dirname, join } from 'node:path'

/**
 * The adapter of Claude Code or Codex brings a copy of the agent, which knows the models there
 * were when the adapter was installed. The person's own keeps itself up to date, so the adapter
 * runs that one when it is newer, and a new model shows in Kalka as soon as it does in their
 * terminal.
 */
interface AdaptedAgent {
  /** The agent's own program, and the adapter's. */
  command: string
  adapter: string
  /** Names the program the adapter runs in place of its copy. */
  variable: string
  /** Where the adapter's packages say which version the copy is, and under what name. */
  manifest: string
  versionField: string
  /** On Windows, the program behind npm's batch file, for an adapter that cannot start that. */
  windowsProgram?: string
}

const AGENTS = {
  'claude-code': {
    command: 'claude',
    adapter: 'claude-agent-acp',
    variable: 'CLAUDE_CODE_EXECUTABLE',
    manifest: '@anthropic-ai/claude-agent-sdk/package.json',
    versionField: 'claudeCodeVersion',
    windowsProgram: '@anthropic-ai/claude-code/bin/claude.exe'
  },
  codex: {
    command: 'codex',
    adapter: 'codex-acp',
    variable: 'CODEX_PATH',
    manifest: '@openai/codex/package.json',
    versionField: 'version'
  }
} satisfies Record<string, AdaptedAgent>

export type AdaptedAgentID = keyof typeof AGENTS

export const isAdaptedAgent = (id: unknown): id is AdaptedAgentID =>
  typeof id === 'string' && Object.hasOwn(AGENTS, id)

const agentOf = (id: AdaptedAgentID): AdaptedAgent => AGENTS[id]

type Version = [major: number, minor: number, patch: number]

/** The numbers in `2.1.357 (Claude Code)` or `codex-cli 0.179.0`; none in a preview's. */
function parseVersion(text: string): Version | null {
  const found = /^(?:[\w-]+ )?(\d+)\.(\d+)\.(\d+)(?=\s|$)/.exec(text.trim())
  return found && [Number(found[1]), Number(found[2]), Number(found[3])]
}

/** Newer within the same major version: the adapter may not speak to another one. */
export function isNewer(own: string, bundled: string): boolean {
  const [left, right] = [parseVersion(own), parseVersion(bundled)]
  if (!left || !right || left[0] !== right[0]) return false
  return left[1] === right[1] ? left[2] > right[2] : left[1] > right[1]
}

async function versionIn(manifest: string, field: string): Promise<string | null> {
  try {
    const version = JSON.parse(await readFile(manifest, 'utf8'))[field]
    return typeof version === 'string' ? version : null
  } catch {
    return null
  }
}

/** The version of the agent its installed adapter brings, or null when it cannot be told. */
export async function bundledVersion(id: AdaptedAgentID, adapter: string): Promise<string | null> {
  const { adapter: name, manifest, versionField } = agentOf(id)
  // On Windows the program is a batch file beside `node_modules`; elsewhere it links into it.
  const starts = [join(dirname(adapter), 'node_modules', '@agentclientprotocol', name)]
  const program = await realpath(adapter).catch(() => null)
  if (program?.includes(join('@agentclientprotocol', name))) starts.push(dirname(program))
  for (const start of starts) {
    for (let folder = start; folder !== dirname(folder); folder = dirname(folder)) {
      const version = await versionIn(join(folder, 'node_modules', manifest), versionField)
      if (version) return version
    }
  }
  return null
}

/** The program the adapter can start for `command`; null when there is none. */
async function startable(command: string, windowsProgram?: string): Promise<string | null> {
  if (!windowsProgram || !/\.(?:cmd|bat)$/i.test(command)) return command
  const program = join(dirname(command), 'node_modules', windowsProgram)
  return access(program).then(
    () => program,
    () => null
  )
}

/** What the search for a newer program asks of the computer. */
export interface ProgramFinder {
  find: (command: string) => Promise<string | null>
  /** What a program answers to `--version`. */
  versionOf: (program: string) => Promise<string | null>
}

/**
 * The variable that has the adapter run the person's own agent, when that is newer than the copy
 * the adapter brings. Nothing when it is not, or when they already named the one to run.
 */
export async function newerAgentProgram(
  id: AdaptedAgentID,
  { find, versionOf }: ProgramFinder,
  environment: NodeJS.ProcessEnv = process.env
): Promise<Record<string, string>> {
  const { adapter, command, variable, windowsProgram } = agentOf(id)
  if (environment[variable]) return {}
  const [own, adapterPath] = await Promise.all([find(command), find(adapter)])
  if (!own || !adapterPath) return {}
  const [program, bundled] = await Promise.all([
    startable(own, windowsProgram),
    bundledVersion(id, adapterPath)
  ])
  if (!program || !bundled) return {}
  const version = await versionOf(program)
  return version && isNewer(version, bundled) ? { [variable]: program } : {}
}
