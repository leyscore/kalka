import { access, readFile, realpath } from 'node:fs/promises'
import { dirname, join } from 'node:path'

/**
 * Claude Code's adapter brings a Claude Code of its own, which knows the models there were when
 * the adapter was installed. The person's own keeps itself up to date, so the adapter runs that
 * one when it is newer, and a new model shows in Kalka as soon as it does in their terminal.
 */

const ADAPTER = '@agentclientprotocol/claude-agent-acp'
const SDK_MANIFEST = join('node_modules', '@anthropic-ai', 'claude-agent-sdk', 'package.json')
/** Where npm puts the program its `claude.cmd` runs: Node cannot start the batch file itself. */
const WINDOWS_PROGRAM = join('node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe')

type Version = [major: number, minor: number, patch: number]

/** The numbers `2.1.357 (Claude Code)` starts with. */
function parseVersion(text: string): Version | null {
  const found = /^\s*(\d+)\.(\d+)\.(\d+)/.exec(text)
  return found && [Number(found[1]), Number(found[2]), Number(found[3])]
}

/** Newer within the same major version: the adapter may not speak to another one. */
export function isNewer(own: string, bundled: string): boolean {
  const [left, right] = [parseVersion(own), parseVersion(bundled)]
  if (!left || !right || left[0] !== right[0]) return false
  return left[1] === right[1] ? left[2] > right[2] : left[1] > right[1]
}

async function versionIn(manifest: string): Promise<string | null> {
  try {
    const { claudeCodeVersion } = JSON.parse(await readFile(manifest, 'utf8'))
    return typeof claudeCodeVersion === 'string' ? claudeCodeVersion : null
  } catch {
    return null
  }
}

/** The version of the Claude Code an installed adapter brings, or null when it cannot be told. */
export async function bundledClaudeCode(adapter: string): Promise<string | null> {
  // On Windows the program is a batch file beside `node_modules`; elsewhere it links into it.
  const starts = [join(dirname(adapter), 'node_modules', ADAPTER)]
  const program = await realpath(adapter).catch(() => null)
  if (program?.includes('claude-agent-acp')) starts.push(dirname(program))
  for (const start of starts) {
    for (let folder = start; folder !== dirname(folder); folder = dirname(folder)) {
      const version = await versionIn(join(folder, SDK_MANIFEST))
      if (version) return version
    }
  }
  return null
}

/** The program behind `claude`, which the adapter can start itself; null when there is none. */
async function startable(claude: string): Promise<string | null> {
  if (!/\.(?:cmd|bat)$/i.test(claude)) return claude
  const program = join(dirname(claude), WINDOWS_PROGRAM)
  return access(program).then(
    () => program,
    () => null
  )
}

export interface ClaudeCodePrograms {
  /** The person's own, and the adapter, where they were found. */
  claude: string | null
  adapter: string | null
  /** What a program answers to `--version`. */
  versionOf: (program: string) => Promise<string | null>
}

/** The person's own Claude Code when it is newer than the one the adapter brings, or null. */
export async function newerClaudeCode(programs: ClaudeCodePrograms): Promise<string | null> {
  const { adapter, claude, versionOf } = programs
  if (!claude || !adapter) return null
  const [program, bundled] = await Promise.all([startable(claude), bundledClaudeCode(adapter)])
  if (!program || !bundled) return null
  const own = await versionOf(program)
  return own && isNewer(own, bundled) ? program : null
}
