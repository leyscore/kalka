import { computed, ref, shallowRef } from 'vue'

import { ACP_AGENTS, IS_TAURI, type ACPAgentDef, type ACPAgentID } from '@kalka/core/constants'

import {
  HARNESS_EXECUTABLE,
  HARNESS_INSTALL_TARGET,
  HARNESS_PACKAGE
} from '@/app/ai/harness/companion'
import { MCP_INSTALL_TARGET, MCP_PACKAGE_NAME } from '@/app/automation/mcp/failure'

import { globalInstallCommand, isOutdatedCompanion } from './companions'
import { installPackage, lookupAgents, type AgentLookup } from './native'

/** The programs of Kalka's own that agents need next to the app: its MCP server, and Pi's runner. */
const COMPANIONS = {
  mcp: {
    executable: 'kalka-mcp-http',
    packageName: MCP_PACKAGE_NAME,
    installTarget: MCP_INSTALL_TARGET
  },
  harness: {
    executable: HARNESS_EXECUTABLE,
    packageName: HARNESS_PACKAGE,
    installTarget: HARNESS_INSTALL_TARGET
  }
} as const

export type CompanionID = keyof typeof COMPANIONS
/** What one click can install: a companion, or the adapter of a coding agent. */
export type InstallTarget = CompanionID | ACPAgentID

export interface DetectedAgent {
  definition: ACPAgentDef
  /** `needs-adapter`: the agent is there, without the adapter Kalka talks to it through. */
  status: 'available' | 'needs-adapter' | 'not-installed'
}

/** Where the last look or installation stopped. What was being installed is named only then. */
export type DiscoveryFailure =
  | { step: 'lookup' | 'npm' }
  | { step: 'install' | 'start'; target: InstallTarget }

export interface CompanionStatus {
  installed: boolean
  /** Of another release than the app. */
  outdated: boolean
  /** Installs or updates it by hand, with the package manager it came from. */
  command: string
}

function companionStatus(id: CompanionID, look: AgentLookup | null): CompanionStatus {
  const { executable, packageName, installTarget } = COMPANIONS[id]
  const path = look?.executables[executable]
  return {
    installed: Boolean(path),
    outdated: Boolean(path) && isOutdatedCompanion(look?.versions[packageName]),
    command: globalInstallCommand(installTarget, path)
  }
}

const isReady = ({ installed, outdated }: CompanionStatus) => installed && !outdated

export function detectedAgents({ executables }: AgentLookup): DetectedAgent[] {
  return ACP_AGENTS.map((definition) => {
    const { command, cliCommand = command } = definition
    if (executables[command]) return { definition, status: 'available' }
    return { definition, status: executables[cliCommand] ? 'needs-adapter' : 'not-installed' }
  })
}

/** What discovery does to the computer, for tests to stand in for. */
export interface AgentComputer {
  lookup: () => Promise<AgentLookup>
  /** `searchPath` is where npm finds the programs it runs. */
  installPackage: (packageName: string, searchPath: string) => Promise<void>
  /** Starts the MCP server again, now that another one is installed. */
  startMCP: () => Promise<void>
}

/** Finds the coding agents and companions, and installs what is missing. `null`: a browser. */
export function createAgentDiscovery(computer: AgentComputer | null) {
  const found = shallowRef<AgentLookup | null>(null)
  const scanning = ref(false)
  const installing = ref<InstallTarget | null>(null)
  const failure = shallowRef<DiscoveryFailure | null>(null)
  let scan: Promise<void> | null = null

  const agents = computed(() => (found.value ? detectedAgents(found.value) : []))
  const npm = computed(() => Boolean(found.value?.executables.npm))
  const harness = computed(() => companionStatus('harness', found.value))
  const mcp = computed(() => {
    const status = companionStatus('mcp', found.value)
    // The server the app ships always matches it, whatever else is installed.
    if (found.value?.bundledMCP)
      return { ...status, installed: true, outdated: false, bundled: true }
    return { ...status, bundled: false }
  })

  async function look({ lookup }: AgentComputer): Promise<void> {
    scanning.value = true
    failure.value = null
    try {
      found.value = await lookup()
    } catch {
      failure.value = { step: 'lookup' }
    } finally {
      scanning.value = false
    }
  }

  /** Looks again. A scan under way answers too, unless `force` needs one that starts now. */
  function refresh(force = false): Promise<void> {
    if (!computer) return Promise.resolve()
    if (scan) return force ? scan.then(() => refresh()) : scan
    scan = look(computer).finally(() => {
      scan = null
    })
    return scan
  }

  /** The package an installation needs from npm: nothing when the target is ready as it is. */
  function missingPackage(target: InstallTarget): string | undefined {
    if (target === 'mcp' || target === 'harness') {
      const status = target === 'mcp' ? mcp.value : harness.value
      return isReady(status) ? undefined : COMPANIONS[target].installTarget
    }
    const agent = agents.value.find(({ definition }) => definition.id === target)
    return agent?.status === 'needs-adapter' ? agent.definition.adapterPackage : undefined
  }

  /**
   * Installs what a target is missing, one target at a time. The MCP server is started too, even
   * when it was there already: asking for it again is how a failed start is tried again.
   */
  async function install(target: InstallTarget): Promise<void> {
    if (!computer || !found.value || installing.value) return
    const packageName = missingPackage(target)
    if (!packageName && target !== 'mcp') return
    if (packageName && !npm.value) {
      failure.value = { step: 'npm' }
      return
    }

    let step: 'install' | 'start' = 'install'
    installing.value = target
    failure.value = null
    try {
      if (packageName) {
        await computer.installPackage(packageName, found.value.searchPath)
        await refresh(true)
        // An older one may still come first on the path.
        if (missingPackage(target)) throw new Error(`${target} is still missing`)
      }
      step = 'start'
      if (target === 'mcp') await computer.startMCP()
    } catch {
      failure.value = { step, target }
    } finally {
      installing.value = null
    }
  }

  return {
    supported: computer !== null,
    /** True from the first completed scan on, including while another one runs. */
    checked: computed(() => found.value !== null),
    scanning,
    installing,
    failure,
    npm,
    agents,
    /** `bundled`: the app's own server answers, with nothing to install. */
    mcp,
    harness,
    refresh,
    install
  }
}

async function startMCP(): Promise<void> {
  const { restartMCPRuntime } = await import('@/app/automation/mcp/runtime')
  const result = await restartMCPRuntime()
  if (!result.ok) throw result.error
}

export const agentDiscovery = createAgentDiscovery(
  IS_TAURI ? { lookup: lookupAgents, installPackage, startMCP } : null
)
