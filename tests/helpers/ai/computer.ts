import { createAgentDiscovery, type AgentComputer } from '@/app/ai/agents/discovery'

const BIN = '/test/bin'

/** The program each package puts on the computer. */
const PROGRAMS: Record<string, string> = {
  '@agentclientprotocol/claude-agent-acp': 'claude-agent-acp',
  '@agentclientprotocol/codex-acp': 'codex-acp',
  '@kalka-design/harness': 'kalka-harness',
  '@kalka-design/mcp-http': 'kalka-mcp-http'
}

const nameOf = (target: string) => target.replace(/(?<=.)@.*$/, '')

/**
 * A computer with some programs on it, whose npm really adds what it installs. Kalka's own
 * programs report the version of the app under test, unless `versions` says another.
 */
export class FakeComputer implements AgentComputer {
  readonly programs: Set<string>
  readonly versions: Record<string, string | null> = {
    '@kalka-design/harness': '0.0.0',
    '@kalka-design/mcp-http': '0.0.0'
  }
  /** Where a program is found, when not with the others. */
  readonly paths: Record<string, string> = {}
  bundledMCP = false
  looks = 0
  /** The packages npm was asked for, and where it was to find its programs. */
  readonly installs: { name: string; searchPath: string }[] = []
  starts = 0

  constructor(...programs: string[]) {
    this.programs = new Set(programs)
  }

  /** What each of these does before it does its work, such as waiting or failing. */
  beforeLook = async (): Promise<void> => undefined
  beforeStart = async (): Promise<void> => undefined
  npm = async (name: string): Promise<void> => {
    this.programs.add(PROGRAMS[name] ?? name)
  }

  lookup = async () => {
    this.looks++
    await this.beforeLook()
    const { versions, bundledMCP } = this
    const found = [...this.programs].map((name) => [name, this.paths[name] ?? `${BIN}/${name}`])
    return { searchPath: BIN, versions, bundledMCP, executables: Object.fromEntries(found) }
  }

  installPackage = async (target: string, searchPath: string) => {
    const name = nameOf(target)
    this.installs.push({ name, searchPath })
    await this.npm(name)
  }

  startMCP = async () => {
    this.starts++
    await this.beforeStart()
  }

  /** What Kalka knows of this computer, after its first look. */
  async discover() {
    const discovery = createAgentDiscovery(this)
    await discovery.refresh()
    return discovery
  }
}

/** Stands in for npm or a start that goes wrong; what it says is for no one to see. */
export async function breaks(): Promise<never> {
  throw new Error('private details of the failure')
}
