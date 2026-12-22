import { computed, ref, toValue, watch, type MaybeRefOrGetter } from 'vue'

import type { ACPAgentDef } from '@kalka/core/constants'

import { MCP_INSTALL_COMMAND } from '@/app/ai/acp/setup-prompt'
import { readPiAccount } from '@/app/ai/harness/pi-settings'

import { agentDiscovery, type DetectedAgent, type DiscoveryError } from './discovery'

const PI = 'harness:pi'

/** What setup knows whichever agent it is for: the checks, npm, and Kalka's MCP server. */
interface SetupState {
  /** False where agents cannot run, so only manual instructions apply. */
  supported: boolean
  /** A check has finished, so a later one keeps showing its results. */
  checked: boolean
  scanning: boolean
  /** npm, which one-click installation runs. */
  npm: boolean
  /** Kalka's MCP server, through which agents reach the canvas. */
  bridge: boolean
  /** The installed MCP server does not match this app's version. */
  bridgeOutdated: boolean
  /** Installs or updates the MCP server by hand. */
  bridgeCommand: string
  installingBridge: boolean
  error: DiscoveryError | null
}

export interface AgentSetupState extends SetupState {
  detected: DetectedAgent | null
  /** The app's own MCP server answers agents, so nothing needs installing for it. */
  bridgeBundled: boolean
  installingAgent: boolean
}

export interface PiSetupState extends SetupState {
  /** The `kalka-harness` companion that runs Pi. */
  companion: boolean
  companionOutdated: boolean
  companionCommand: string
  installingCompanion: boolean
  /** The default model set in Pi, used unless Kalka names another. */
  defaultModel: string | null
}

/** A Kalka companion as setup presents it, with the one-click fix that applies. */
export interface CompanionCheck {
  /** Installed and matching this app. */
  ready: boolean
  outdated: boolean
  installing: boolean
  /** Absent once ready, and without npm, which one-click installation runs. */
  action: 'install' | 'update' | null
}

/** Why setup cannot finish on its own, in the order the person should address it. */
export type SetupProblem = 'needs-npm' | 'install-failed' | 'mcp-start-failed' | 'lookup-failed'

const PROBLEMS: Record<DiscoveryError, SetupProblem> = {
  npm: 'needs-npm',
  install: 'install-failed',
  'canvas-install': 'install-failed',
  'harness-install': 'install-failed',
  'canvas-start': 'mcp-start-failed',
  lookup: 'lookup-failed'
}

/** The problem to show, leaving out an installation of something this setup has no part in. */
function setupProblem(
  { error }: SetupState,
  needsNpm: boolean,
  elsewhere: DiscoveryError
): SetupProblem | null {
  if (needsNpm) return 'needs-npm'
  return error && error !== elsewhere ? PROBLEMS[error] : null
}

function companionCheck(
  npm: boolean,
  {
    installed,
    outdated,
    installing
  }: { installed: boolean; outdated: boolean; installing: boolean }
): CompanionCheck {
  const ready = installed && !outdated
  const fix = outdated ? 'update' : 'install'
  return { ready, outdated, installing, action: ready || !npm ? null : fix }
}

function bridgeCheck(setup: SetupState): CompanionCheck {
  return companionCheck(setup.npm, {
    installed: setup.bridge,
    outdated: setup.bridgeOutdated,
    installing: setup.installingBridge
  })
}

/** A coding agent's setup: its CLI and adapter, the MCP server, and what to run by hand. */
export interface AgentSetupView {
  bridge: CompanionCheck
  /** The adapter can be installed with one click. */
  canInstallAdapter: boolean
  busy: boolean
  problem: SetupProblem | null
  /** Commands for where one-click installation cannot help. */
  manualAgentCommand: string | null
  manualBridgeCommand: string | null
}

function manualAgentCommand(agent: ACPAgentDef, setup: AgentSetupState): string | null {
  if (setup.detected?.status === 'available') return null
  const oneClick = agent.adapterPackage && setup.supported && setup.npm && setup.error !== 'install'
  return oneClick ? null : (agent.installCommand ?? null)
}

function manualBridgeCommand(ready: boolean, setup: AgentSetupState): string | null {
  if (!setup.supported) return MCP_INSTALL_COMMAND
  const oneClick = setup.npm && setup.error !== 'canvas-install'
  return ready || oneClick ? null : setup.bridgeCommand
}

export function agentSetupView(agent: ACPAgentDef, setup: AgentSetupState): AgentSetupView {
  const bridge = bridgeCheck(setup)
  const needsAdapter = setup.detected?.status === 'needs-adapter'
  const needsNpm = !setup.npm && (needsAdapter || (setup.detected !== null && !bridge.ready))
  return {
    bridge,
    canInstallAdapter: needsAdapter && setup.npm,
    busy: setup.installingAgent || setup.installingBridge,
    problem: setupProblem(setup, needsNpm, 'harness-install'),
    manualAgentCommand: manualAgentCommand(agent, setup),
    manualBridgeCommand: manualBridgeCommand(bridge.ready, setup)
  }
}

/** Pi's setup: the Harness companion, the MCP server, and what to run by hand. */
export interface PiSetupView {
  companion: CompanionCheck
  bridge: CompanionCheck
  busy: boolean
  problem: SetupProblem | null
  manualCommands: string[]
}

export function piSetupView(setup: PiSetupState): PiSetupView {
  const bridge = bridgeCheck(setup)
  const companion = companionCheck(setup.npm, {
    installed: setup.companion,
    outdated: setup.companionOutdated,
    installing: setup.installingCompanion
  })
  const missing: string[] = []
  if (!companion.ready) missing.push(setup.companionCommand)
  if (!bridge.ready) missing.push(setup.bridgeCommand)
  const oneClick =
    setup.npm && setup.error !== 'harness-install' && setup.error !== 'canvas-install'
  return {
    companion,
    bridge,
    busy: setup.installingCompanion || setup.installingBridge,
    problem: setupProblem(setup, setup.checked && !setup.npm && missing.length > 0, 'install'),
    manualCommands: oneClick ? [] : missing
  }
}

/** Setup state of the coding agents and Pi, for guided setup and model settings. */
export function useAgentSetup(discovery = agentDiscovery, readPi = readPiAccount) {
  const piDefaultModel = ref<string | null>(null)
  const readingPi = ref(false)

  function sharedState(): SetupState {
    return {
      supported: discovery.supported,
      checked: discovery.checked.value,
      scanning: discovery.scanning.value,
      npm: discovery.npmAvailable.value,
      bridge: discovery.canvasBridgeAvailable.value,
      bridgeOutdated: discovery.canvasBridgeOutdated.value,
      bridgeCommand: discovery.canvasBridgeCommand.value,
      installingBridge: discovery.installing.value === 'canvas',
      error: discovery.error.value
    }
  }

  function detectedAgent(providerID: string): DetectedAgent | null {
    return (
      discovery.agents.value.find(({ definition }) => `acp:${definition.id}` === providerID) ?? null
    )
  }

  function agentSetup(providerID: string): AgentSetupState {
    const detected = detectedAgent(providerID)
    return {
      ...sharedState(),
      detected,
      bridgeBundled: discovery.canvasBridgeBundled.value,
      installingAgent: detected?.definition.id === discovery.installing.value
    }
  }

  function piSetup(providerID: string): PiSetupState | undefined {
    if (providerID !== PI) return undefined
    return {
      ...sharedState(),
      scanning: discovery.scanning.value || readingPi.value,
      companion: discovery.harnessAvailable.value,
      companionOutdated: discovery.harnessOutdated.value,
      companionCommand: discovery.harnessCommand.value,
      installingCompanion: discovery.installing.value === 'harness',
      defaultModel: piDefaultModel.value
    }
  }

  async function installAgent(providerID: string): Promise<void> {
    const detected = detectedAgent(providerID)
    if (providerID === PI) await discovery.setupHarness()
    else if (detected) await discovery.install(detected.definition.id)
  }

  async function refreshAgents(): Promise<void> {
    if (!discovery.supported) return
    readingPi.value = true
    try {
      const [account] = await Promise.all([readPi().catch(() => null), discovery.refresh(true)])
      piDefaultModel.value = account?.defaultModel ?? null
    } finally {
      readingPi.value = false
    }
  }

  return {
    agentSetup,
    piSetup,
    installAgent,
    refreshAgents,
    setupCanvasBridge: () => discovery.setupCanvasBridge()
  }
}

/**
 * Pi's setup while `active`, checked each time it becomes active. Undefined outside the desktop
 * app, where Pi cannot run and there is nothing to check.
 */
export function usePiSetup(active: MaybeRefOrGetter<boolean>, setup = useAgentSetup()) {
  watch(
    () => toValue(active),
    (on) => {
      if (on) void setup.refreshAgents()
    },
    { immediate: true }
  )
  return {
    state: computed(() => {
      const pi = toValue(active) ? setup.piSetup(PI) : undefined
      return pi?.supported ? pi : undefined
    }),
    refresh: setup.refreshAgents,
    installCompanion: () => setup.installAgent(PI),
    installBridge: setup.setupCanvasBridge
  }
}
