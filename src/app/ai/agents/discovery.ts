import { computed, ref, shallowRef } from 'vue'

import { ACP_AGENTS, IS_TAURI, type ACPAgentDef, type ACPAgentID } from '@kalka/core/constants'

import {
  HARNESS_EXECUTABLE,
  HARNESS_INSTALL_TARGET,
  HARNESS_PACKAGE
} from '@/app/ai/harness/companion'
import { MCP_INSTALL_TARGET, MCP_PACKAGE_NAME } from '@/app/automation/mcp/failure'

import { globalInstallCommand, isOutdatedCompanion } from './companions'
import {
  installAgentAdapter,
  installCanvasBridge,
  installHarnessCompanion,
  lookupAgents,
  type AgentLookup
} from './native'

export interface DetectedAgent {
  definition: ACPAgentDef
  cliPath: string | null
  adapterPath: string | null
  status: 'available' | 'needs-adapter' | 'not-installed'
}

/** What went wrong in the last lookup or installation. */
export type DiscoveryError =
  | 'lookup'
  | 'install'
  | 'npm'
  | 'canvas-install'
  | 'canvas-start'
  | 'harness-install'

/** A program of Kalka's own that agents need next to the app. */
interface Companion {
  executable: string
  packageName: string
  installTarget: string
}

const MCP_SERVER: Companion = {
  executable: 'kalka-mcp-http',
  packageName: MCP_PACKAGE_NAME,
  installTarget: MCP_INSTALL_TARGET
}
const HARNESS: Companion = {
  executable: HARNESS_EXECUTABLE,
  packageName: HARNESS_PACKAGE,
  installTarget: HARNESS_INSTALL_TARGET
}

/** How a companion was found: what it is, and the command that installs or updates it by hand. */
function companionStatus(lookup: AgentLookup | null, companion: Companion) {
  const path = lookup?.executables[companion.executable]
  const available = Boolean(path)
  return {
    available,
    outdated: available && isOutdatedCompanion(lookup?.versions[companion.packageName]),
    command: globalInstallCommand(companion.installTarget, path)
  }
}

export function detectedAgents({ executables }: AgentLookup): DetectedAgent[] {
  return ACP_AGENTS.map((definition) => {
    const adapterPath = executables[definition.command] ?? null
    const cliPath = executables[definition.cliCommand ?? definition.command] ?? null
    let status: DetectedAgent['status'] = cliPath ? 'needs-adapter' : 'not-installed'
    if (adapterPath) status = 'available'
    return { definition, cliPath, adapterPath, status }
  })
}

/** Finds the coding agents and companions on this computer, and installs what is missing. */
export function createAgentDiscovery(options: {
  enabled: boolean
  lookup: () => Promise<AgentLookup>
  install: (agent: ACPAgentDef, searchPath: string) => Promise<void>
  installBridge?: (searchPath: string) => Promise<void>
  restartBridge?: () => Promise<void>
  installHarness?: (searchPath: string) => Promise<void>
}) {
  const found = shallowRef<AgentLookup | null>(null)
  const scanning = ref(false)
  const installing = ref<ACPAgentID | 'canvas' | 'harness' | null>(null)
  const error = ref<DiscoveryError | null>(null)
  let scan: Promise<void> | null = null

  const agents = computed(() => (found.value ? detectedAgents(found.value) : []))
  const npmAvailable = computed(() => Boolean(found.value?.executables.npm))
  const harness = computed(() => companionStatus(found.value, HARNESS))
  const bridge = computed(() => {
    const status = companionStatus(found.value, MCP_SERVER)
    const bundled = found.value?.bundledMCP === true
    // The server the app ships always matches it, whatever else is installed.
    return bundled
      ? { ...status, bundled, available: true, outdated: false }
      : { ...status, bundled }
  })

  function agentStatus(id: ACPAgentID) {
    return agents.value.find(({ definition }) => definition.id === id)?.status
  }

  async function runScan(): Promise<void> {
    scanning.value = true
    error.value = null
    try {
      found.value = await options.lookup()
    } catch {
      error.value = 'lookup'
    } finally {
      scanning.value = false
    }
  }

  /** Looks again. A scan under way answers too, unless `force` needs one that starts now. */
  function refresh(force = false): Promise<void> {
    if (!options.enabled) return Promise.resolve()
    if (scan) return force ? scan.then(() => refresh()) : scan
    scan = runScan().finally(() => {
      scan = null
    })
    return scan
  }

  /** Runs one installation at a time; `steps` answers what went wrong, `failure` when it throws. */
  async function runInstall(
    target: ACPAgentID | 'canvas' | 'harness',
    failure: DiscoveryError,
    steps: () => Promise<DiscoveryError | null>
  ): Promise<void> {
    installing.value = target
    error.value = null
    try {
      const problem = await steps()
      if (problem) error.value = problem
    } catch {
      error.value = failure
    } finally {
      installing.value = null
    }
  }

  /** Where npm looks for programs, when an installation may start; names npm when it is missing. */
  function installPath(): string | null {
    if (npmAvailable.value) return found.value?.searchPath ?? null
    error.value = 'npm'
    return null
  }

  async function install(id: ACPAgentID): Promise<void> {
    if (!options.enabled || installing.value || agentStatus(id) !== 'needs-adapter') return
    const agent = ACP_AGENTS.find((definition) => definition.id === id)
    if (!agent?.adapterPackage) return
    const searchPath = installPath()
    if (searchPath === null) return
    await runInstall(id, 'install', async () => {
      await options.install(agent, searchPath)
      await refresh(true)
      return agentStatus(id) === 'available' ? null : 'install'
    })
  }

  const bridgeReady = () => bridge.value.available && !bridge.value.outdated
  const harnessReady = () => harness.value.available && !harness.value.outdated

  async function startBridge(): Promise<DiscoveryError | null> {
    try {
      await options.restartBridge?.()
      return null
    } catch {
      return 'canvas-start'
    }
  }

  async function setupCanvasBridge(): Promise<void> {
    if (!options.enabled || installing.value || !found.value) return
    if (bridgeReady()) {
      await runInstall('canvas', 'canvas-start', startBridge)
      return
    }
    const searchPath = installPath()
    if (searchPath === null) return
    await runInstall('canvas', 'canvas-install', async () => {
      if (!options.installBridge) return 'canvas-install'
      await options.installBridge(searchPath)
      await refresh(true)
      return bridgeReady() ? startBridge() : 'canvas-install'
    })
  }

  async function setupHarness(): Promise<void> {
    if (!options.enabled || installing.value || !found.value || harnessReady()) return
    const searchPath = installPath()
    if (searchPath === null) return
    await runInstall('harness', 'harness-install', async () => {
      if (!options.installHarness) return 'harness-install'
      await options.installHarness(searchPath)
      await refresh(true)
      return harnessReady() ? null : 'harness-install'
    })
  }

  return {
    supported: options.enabled,
    /** A lookup has finished, so a later rescan can keep showing its results. */
    checked: computed(() => found.value !== null),
    scanning,
    installing,
    error,
    npmAvailable,
    agents,
    availableAgents: computed(() => agents.value.filter(({ status }) => status === 'available')),
    canvasBridgeAvailable: computed(() => bridge.value.available),
    /** The app's own MCP server, which agents reach without installing anything. */
    canvasBridgeBundled: computed(() => bridge.value.bundled),
    canvasBridgeOutdated: computed(() => bridge.value.outdated),
    canvasBridgeCommand: computed(() => bridge.value.command),
    harnessAvailable: computed(() => harness.value.available),
    harnessOutdated: computed(() => harness.value.outdated),
    harnessCommand: computed(() => harness.value.command),
    refresh,
    install,
    setupCanvasBridge,
    setupHarness
  }
}

export const agentDiscovery = createAgentDiscovery({
  enabled: IS_TAURI,
  lookup: lookupAgents,
  install: installAgentAdapter,
  installBridge: installCanvasBridge,
  installHarness: installHarnessCompanion,
  async restartBridge() {
    const { restartMCPRuntime } = await import('@/app/automation/mcp/runtime')
    const result = await restartMCPRuntime()
    if (!result.ok) throw result.error
  }
})
