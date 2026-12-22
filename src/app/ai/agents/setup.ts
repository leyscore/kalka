import { useAsyncState, watchImmediate } from '@vueuse/core'
import { computed, toValue, type MaybeRefOrGetter } from 'vue'

import type { ACPAgentDef } from '@kalka/core/constants'

import { MCP_INSTALL_COMMAND } from '@/app/ai/acp/setup-prompt'
import { readPiAccount } from '@/app/ai/harness/pi-settings'

import {
  agentDiscovery,
  type CompanionID,
  type CompanionStatus,
  type DetectedAgent,
  type DiscoveryFailure,
  type InstallTarget
} from './discovery'

const PI = 'harness:pi'

/** What is known of the computer, whichever agent is being set up. */
interface ComputerState {
  /** False in a browser, which can only say what to run by hand. */
  supported: boolean
  scanning: boolean
  /** A look has finished: a later one keeps showing its results. */
  checked: boolean
  /** One-click installation goes through npm. */
  npm: boolean
  /** The server through which every agent reaches the canvas. */
  mcp: CompanionStatus & { bundled: boolean }
  /** What is being installed right now, for this agent or another. */
  installing: InstallTarget | null
  failure: DiscoveryFailure | null
}

export interface AgentSetupState extends ComputerState {
  detected: DetectedAgent | null
}

export interface PiSetupState extends ComputerState {
  harness: CompanionStatus
  /** Chosen in Pi itself, and used unless Kalka names another. */
  defaultModel: string | null
}

/** State of the MCP server or the Harness on this computer, with its one-click repair. */
export interface CompanionCheck {
  state: 'missing' | 'outdated' | 'ready'
  installing: boolean
  /** One click puts it right. */
  fixable: boolean
}

/** What the person has to know or do before setup can go on. */
export type SetupProblem = 'needs-npm' | 'install-failed' | 'mcp-start-failed' | 'lookup-failed'

function companionCheck(
  { npm, installing }: ComputerState,
  id: CompanionID,
  { installed, outdated }: CompanionStatus
): CompanionCheck {
  const present = outdated ? 'outdated' : 'ready'
  const state = installed ? present : 'missing'
  return { state, installing: installing === id, fixable: npm && state !== 'ready' }
}

const PROBLEMS: Record<DiscoveryFailure['step'], SetupProblem> = {
  npm: 'needs-npm',
  install: 'install-failed',
  start: 'mcp-start-failed',
  lookup: 'lookup-failed'
}

const isCompanion = (target: InstallTarget): target is CompanionID =>
  target === 'mcp' || target === 'harness'

/** What failed to install, which is then left to do by hand. */
function failedInstall({ failure }: ComputerState): InstallTarget | null {
  return failure?.step === 'install' ? failure.target : null
}

/** A coding agent's setup: the agent with its adapter, the MCP server, and the commands of both. */
export function agentSetupView(agent: ACPAgentDef, setup: AgentSetupState) {
  const { supported, npm, detected, installing, failure } = setup
  const mcp = companionCheck(setup, 'mcp', setup.mcp)
  const failed = failedInstall(setup)
  const adapterMissing = detected?.status === 'needs-adapter'

  /** Installing by hand is for what one click cannot do, or just failed to. */
  function agentCommand(): string | undefined {
    const oneClick = supported && npm && agent.adapterPackage && (!failed || isCompanion(failed))
    return oneClick || detected?.status === 'available' ? undefined : agent.installCommand
  }
  function mcpCommand(): string | undefined {
    if (!supported) return MCP_INSTALL_COMMAND
    const oneClick = npm && failed !== 'mcp'
    return oneClick || mcp.state === 'ready' ? undefined : setup.mcp.command
  }

  const installingAdapter = installing !== null && installing === detected?.definition.id
  let problem = failure && failed !== 'harness' ? PROBLEMS[failure.step] : null
  if (!npm && (adapterMissing || (detected && mcp.state !== 'ready'))) problem = 'needs-npm'
  return {
    mcp,
    problem,
    canInstallAdapter: adapterMissing && npm,
    installingAdapter,
    busy: installingAdapter || mcp.installing,
    commands: { agent: agentCommand(), mcp: mcpCommand() }
  }
}

/** Pi's setup: the program that runs it, the MCP server, and what to run by hand. */
export function piSetupView(setup: PiSetupState) {
  const { npm, failure } = setup
  const harness = companionCheck(setup, 'harness', setup.harness)
  const mcp = companionCheck(setup, 'mcp', setup.mcp)
  const failed = failedInstall(setup)
  const companionFailed = failed !== null && isCompanion(failed)

  const byHand = [
    harness.state !== 'ready' && setup.harness.command,
    mcp.state !== 'ready' && setup.mcp.command
  ].filter((command) => command !== false)
  let problem = failure && (!failed || companionFailed) ? PROBLEMS[failure.step] : null
  if (setup.checked && !npm && byHand.length > 0) problem = 'needs-npm'
  return {
    harness,
    mcp,
    problem,
    busy: harness.installing || mcp.installing,
    commands: npm && !companionFailed ? [] : byHand
  }
}

/** Joins the scan of this computer with the state of Pi's account, for setup and for Settings. */
export function useAgentSetup(discovery = agentDiscovery, readPi = readPiAccount) {
  const pi = useAsyncState(() => readPi().catch(() => null), null, {
    immediate: false,
    resetOnExecute: false
  })

  const computer = computed<ComputerState>(() => ({
    supported: discovery.supported,
    scanning: discovery.scanning.value,
    checked: discovery.checked.value,
    npm: discovery.npm.value,
    mcp: discovery.mcp.value,
    installing: discovery.installing.value,
    failure: discovery.failure.value
  }))

  function agentSetup(providerID: string): AgentSetupState {
    const detected = discovery.agents.value.find(
      ({ definition }) => `acp:${definition.id}` === providerID
    )
    return { ...computer.value, detected: detected ?? null }
  }

  function piSetup(providerID: string): PiSetupState | undefined {
    if (providerID !== PI) return undefined
    return {
      ...computer.value,
      scanning: discovery.scanning.value || pi.isLoading.value,
      harness: discovery.harness.value,
      defaultModel: pi.state.value?.defaultModel ?? null
    }
  }

  /** Installs what this agent lacks to talk to Kalka: its adapter, or Pi's runner. */
  async function installAgent(providerID: string): Promise<void> {
    const agent = agentSetup(providerID).detected?.definition.id
    const target = providerID === PI ? 'harness' : agent
    if (target) await discovery.install(target)
  }

  async function refreshAgents(): Promise<void> {
    if (discovery.supported) await Promise.all([pi.execute(), discovery.refresh(true)])
  }

  return {
    agentSetup,
    piSetup,
    installAgent,
    installMCP: () => discovery.install('mcp'),
    refreshAgents
  }
}

/** Pi alone, for a screen that shows it: looked for whenever `shown` turns true. */
export function usePiSetup(shown: MaybeRefOrGetter<boolean>, setup = useAgentSetup()) {
  watchImmediate(
    () => toValue(shown),
    (isShown) => {
      if (isShown) void setup.refreshAgents()
    }
  )
  return {
    /** Undefined in a browser too, where Pi cannot run and there is nothing to tell. */
    state: computed(() => {
      if (!toValue(shown)) return undefined
      const pi = setup.piSetup(PI)
      return pi?.supported ? pi : undefined
    }),
    refresh: setup.refreshAgents,
    install: (part: 'agent' | 'mcp') =>
      part === 'mcp' ? setup.installMCP() : setup.installAgent(PI)
  }
}
