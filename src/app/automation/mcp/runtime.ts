import { useIntervalFn } from '@vueuse/core'
import { compact } from 'es-toolkit/array'
import { reactive } from 'vue'

import type { EditorStore } from '@/app/editor/active-store'
import { whenIdle } from '@/app/runtime/idle'
import { createMutex } from '@/app/runtime/mutex'
import { isTauri } from '@/app/tauri/env'

import { mcpFailure, type MCPFailure } from './failure'
import { setMCPToolDescriptors } from './preferences'
import {
  getAutomationHealthFailure,
  getAutomationStartupFailure,
  getMCPServerURL,
  readAutomationHealth,
  spawnMCPIfNeeded,
  type AutomationHealth,
  type AutomationServerHandle
} from './spawn'
import { followMCPWindowTarget } from './window-target'

/** How often the app looks whether a server it did not start is still there. */
const WATCH_INTERVAL_MS = 3000

/** The longest a scheduled start waits for the app to be idle. */
const LONGEST_IDLE_WAIT_MS = 3000

export type MCPRuntimeStatus = 'idle' | 'starting' | 'running' | 'stopped' | 'error'

/** What Settings shows of the server. */
export interface MCPRuntimeState {
  status: MCPRuntimeStatus
  /** Why there is no server; Settings has the words for it. */
  failure: MCPFailure | null
  version: string | null
  endpoint: string
  /** Whether a health check that someone asked for is under way. */
  checking: boolean
  /** Whether something else than this window started the server. */
  externallyManaged: boolean
}

export type MCPRuntimeResult = { ok: true } | { ok: false; error: Error }

type StoreGetter = () => EditorStore

/** What the service does to the world, which tests stand in for. */
export interface MCPRuntimeDependencies {
  spawn: () => Promise<AutomationServerHandle | null>
  readHealth: (token?: string | null, includeTools?: boolean) => Promise<AutomationHealth | null>
  /** Why the last `spawn`, and the last `readHealth`, came back with nothing. */
  getStartupFailure: () => MCPFailure | null
  getHealthFailure: () => MCPFailure | null
  setToolDescriptors: (tools: NonNullable<AutomationHealth['tools']>) => void
  /** Connects this page to the server, until the function it gives is called. */
  connect: (getStore: StoreGetter, authToken: string | null) => () => void
  canConnect: () => boolean
  /** Runs `task` every so often, until the function it gives is called. */
  repeat: (task: () => void) => () => void
}

const asError = (error: unknown) => (error instanceof Error ? error : new Error(String(error)))

const notReady = () => new Error('Editor is not ready')

/**
 * Looks after the MCP server of this window: finds or starts it, connects the page to it, and ends
 * it. Whatever is asked happens in turn, so a check under way never shows a server stopped since.
 */
export function createMCPRuntimeService(dependencies: MCPRuntimeDependencies) {
  const { spawn, readHealth, setToolDescriptors, connect, canConnect } = dependencies
  const nothingYet = { version: null, failure: null, checking: false, externallyManaged: false }
  const endpoint = getMCPServerURL()
  const state = reactive<MCPRuntimeState>({ status: 'idle', endpoint, ...nothingYet })

  let server: AutomationServerHandle | null = null
  let editor: StoreGetter | null = null
  /** Takes this page off the server, while it is on it. */
  let leave: (() => void) | null = null
  /** Ends the watch on a server that this window did not start, while there is one. */
  let unwatch: (() => void) | null = null
  /** Whether this window is the one to connect: the desktop app's editor in front is. */
  let inFront = true
  /** Whether Settings has asked for the tools, which make the health check much longer. */
  let listsTools = false

  const turn = createMutex()
  async function inTurn(step: () => Promise<void>): Promise<MCPRuntimeResult> {
    const done = await turn()
    try {
      await step()
      return { ok: true }
    } catch (error) {
      return { ok: false, error: asError(error) }
    } finally {
      done()
    }
  }

  function showHealth({ version, tools = [] }: Partial<AutomationHealth>) {
    state.version = version ?? null
    setToolDescriptors(tools)
  }

  function showRunning(health: AutomationHealth) {
    showHealth(health)
    Object.assign(state, { status: 'running', failure: null })
  }

  function join() {
    if (editor && inFront && canConnect()) leave ??= connect(editor, server?.authToken ?? null)
  }

  function letGo() {
    leave?.()
    leave = null
  }

  async function dropServer() {
    letGo()
    unwatch?.()
    unwatch = null
    const dropped = server
    server = null
    await dropped?.disconnect()
  }

  /** The cause a person can act on: nothing started, else what answered in the server's place. */
  function whyNotRunning(): MCPFailure {
    const start = dependencies.getStartupFailure()
    const health = dependencies.getHealthFailure()
    const answered = health?.code === 'rejected' || health?.code === 'malformed' ? health : null
    const known = server ? (answered ?? start) : (start ?? answered)
    return known ?? mcpFailure('unreachable', getMCPServerURL())
  }

  async function bringUp() {
    Object.assign(state, { status: 'starting', failure: null, externallyManaged: false })
    let thrown: unknown[] = []
    try {
      server = await spawn()
      const health = await readHealth(server?.authToken, listsTools)
      if (health) {
        state.externallyManaged = server?.managed === false
        if (server?.isThere) unwatch ??= dependencies.repeat(() => void inTurn(replaceLost))
        letGo()
        join()
        return showRunning(health)
      }
    } catch (error) {
      thrown = [asError(error)]
    }

    const failure = whyNotRunning()
    const summary = compact([failure.code, failure.detail]).join(': ')
    const leftover = await dropServer().then(() => null, asError)
    Object.assign(state, { status: 'error', failure })
    console.warn('[MCP]', summary, ...thrown)
    throw new Error(leftover ? `${summary}. Cleanup failed: ${leftover.message}` : summary)
  }

  async function takeDown() {
    try {
      await dropServer()
      Object.assign(state, { status: 'stopped', failure: null })
    } catch (error) {
      const failure = mcpFailure('unknown', asError(error).message)
      Object.assign(state, { status: 'error', failure })
      throw error
    } finally {
      state.externallyManaged = false
      showHealth({})
    }
  }

  async function check() {
    state.checking = true
    listsTools = true
    try {
      const health = await readHealth(server?.authToken, listsTools)
      if (health) return showRunning(health)
      showHealth({})
      // Nothing is left there for someone else to look after, so people may start one.
      state.externallyManaged = false
      if (state.status !== 'error') state.status = 'stopped'
    } catch (error) {
      const failure = mcpFailure('unreachable', asError(error).message)
      Object.assign(state, { status: 'error', failure })
      throw error
    } finally {
      state.checking = false
    }
  }

  /**
   * Connects the page, or lets go, as the window comes forward or not. The server it knew may be
   * gone with the window that started it, or belong to another, so it then finds or starts one.
   */
  async function followFront() {
    if (!inFront) return letGo()
    if (state.status !== 'running' || !editor || !canConnect()) return
    if (server?.managed && (await readHealth(server.authToken))) return join()
    await takeDown()
    await bringUp()
  }

  /**
   * Finds or starts another server once one that this window did not start is gone, such as with
   * the other Kalka app that ran it. A window at the back leaves that to the one in front.
   */
  async function replaceLost() {
    if (!inFront || !server?.isThere || (await server.isThere())) return
    await takeDown()
    await bringUp()
  }

  /** The latest start, which whoever needs the server waits for. */
  let started: Promise<MCPRuntimeResult> | null = null
  let cancelPlan: (() => void) | null = null

  function begin(step: () => Promise<void>) {
    cancelPlan?.()
    cancelPlan = null
    return (started = inTurn(step))
  }

  function start(getStore: StoreGetter): Promise<MCPRuntimeResult> {
    editor = getStore
    return begin(bringUp)
  }

  async function startAgain() {
    await takeDown()
    if (editor) return bringUp()
    state.status = 'error'
    throw notReady()
  }

  return {
    state,
    start,
    refresh: () => inTurn(check),
    restart: () => begin(startAgain),
    stop: () => {
      const stopped = begin(async () => {
        await takeDown().finally(() => (editor = null))
      })
      started = null
      return stopped
    },
    /** Tells whether this window is now the one to connect; see `./window-target`. */
    setBridgeTarget(isTarget: boolean) {
      inFront = isTarget
      return inTurn(followFront)
    },
    /**
     * Starts the server once `defer` runs its task, such as when the app is idle after its first
     * screen, so it never delays opening files or painting. `ensure` starts it sooner.
     */
    schedule(getStore: StoreGetter, defer: (task: () => void) => () => void): void {
      editor = getStore
      if (started || cancelPlan) return
      cancelPlan = defer(() => {
        cancelPlan = null
        if (editor && !started) void start(editor)
      })
    },
    /** Starts a scheduled server now, or waits for the start already under way. */
    ensure: async (): Promise<MCPRuntimeResult> => {
      if (started) return started
      return editor ? start(editor) : { ok: false, error: notReady() }
    }
  }
}

/**
 * Connects the page to the server. The bridge carries every tool handler, so its code loads with
 * the first connection rather than with the app.
 */
function connectBridge(getStore: StoreGetter, authToken: string | null): () => void {
  let wanted = true
  const bridge = import('@/app/automation/bridge/server').then(({ connectAutomation }) =>
    wanted ? connectAutomation(getStore, authToken) : null
  )
  return () => {
    wanted = false
    void bridge.then((connected) => connected?.disconnect())
  }
}

/** Only the desktop app and the development server connect a page to the MCP server. */
const canConnectBridge = () => import.meta.env.DEV || isTauri()

const service = createMCPRuntimeService({
  spawn: spawnMCPIfNeeded,
  readHealth: readAutomationHealth,
  getStartupFailure: getAutomationStartupFailure,
  getHealthFailure: getAutomationHealthFailure,
  setToolDescriptors: setMCPToolDescriptors,
  connect: connectBridge,
  canConnect: canConnectBridge,
  repeat: (task) => useIntervalFn(task, WATCH_INTERVAL_MS).pause
})

export const {
  state: mcpRuntime,
  start: startMCPRuntime,
  stop: stopMCPRuntime,
  restart: restartMCPRuntime,
  refresh: refreshMCPRuntime,
  /** Starts the server now if it still waits for the app to be idle, and waits for it. */
  ensure: ensureMCPRuntime
} = service

/**
 * Starts the server when the app is next idle; see `whenIdle`. A hosted web app never connects to
 * one, so it does not look for one either: Chrome asks the person before a site may reach
 * `127.0.0.1`, which would greet every visitor of the web app with a permission prompt.
 */
export function scheduleMCPRuntime(getStore: StoreGetter): void {
  if (!canConnectBridge()) return
  followMCPWindowTarget((isTarget) => void service.setBridgeTarget(isTarget))
  service.schedule(getStore, (task) => whenIdle(task, LONGEST_IDLE_WAIT_MS))
}
