import { noop } from '@vueuse/core'
import { reactive, watch, type Ref } from 'vue'

import { getWebMCPTools, type WebMCPMode } from './policy'
import { registerWebMCPTools, type WebMCPExecutionTarget, type WebMCPHost } from './registration'

export interface WebMCPRuntimeState {
  status: 'unsupported' | 'off' | 'starting' | 'ready' | 'error'
  error: string | null
  /** How many tools the browser's agent has. */
  toolCount: number
}

/** Offers tools to the browser's agent as the access people give it changes. */
export function createWebMCPRuntimeService() {
  const state = reactive<WebMCPRuntimeState>({ status: 'off', toolCount: 0, error: null })
  const show = (status: WebMCPRuntimeState['status'], more: Partial<WebMCPRuntimeState> = {}) =>
    Object.assign(state, { toolCount: 0, error: null, ...more, status })

  /** Takes back the tools offered now, or being offered. */
  let withdraw: () => void = noop
  let unwatch: () => void = noop
  /** Registering waits for the round before, which stops at its next tool once withdrawn. */
  let rounds = Promise.resolve()

  function offer(
    host: WebMCPHost | undefined,
    mode: WebMCPMode,
    getTarget: () => WebMCPExecutionTarget
  ): void {
    withdraw()
    withdraw = noop
    if (!host) return void show('unsupported')
    if (mode === 'off') return void show('off')

    show('starting')
    const round = new AbortController()
    const isOver = () => round.signal.aborted
    withdraw = () => round.abort()
    const before = rounds
    const register = async () => {
      await before
      if (isOver()) return
      const registration = registerWebMCPTools(host, getTarget, mode)
      round.signal.addEventListener('abort', registration.dispose)
      try {
        await registration.ready
        if (!isOver()) show('ready', { toolCount: getWebMCPTools(mode).length })
      } catch (error) {
        if (!isOver())
          show('error', { error: error instanceof Error ? error.message : String(error) })
      }
    }
    rounds = register()
  }

  function stop(): void {
    unwatch()
    withdraw()
    unwatch = withdraw = noop
    show('off')
  }

  function start(
    host: WebMCPHost | undefined,
    mode: Readonly<Ref<WebMCPMode>>,
    getTarget: () => WebMCPExecutionTarget
  ) {
    stop()
    unwatch = watch(mode, (access) => offer(host, access, getTarget), {
      immediate: true,
      flush: 'sync'
    })
    return stop
  }

  return { state, start, stop }
}
