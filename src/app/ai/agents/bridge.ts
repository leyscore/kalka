import { promiseTimeout } from '@vueuse/core'
import { onMounted, ref, type Ref } from 'vue'

import { AUTOMATION_HTTP_PORT, IS_TAURI } from '@kalka/core/constants'

const HEALTH_URL = `http://127.0.0.1:${AUTOMATION_HTTP_PORT}/health`
const ATTEMPTS = 3
const PATIENCE_MS = 2000
const PAUSE_MS = 1000

async function answers(): Promise<boolean> {
  try {
    const { ok } = await fetch(HEALTH_URL, { signal: AbortSignal.timeout(PATIENCE_MS) })
    return ok
  } catch (cause) {
    console.error('[MCP] health check failed:', cause instanceof Error ? cause.message : cause)
    return false
  }
}

/**
 * Whether the local server that coding agents draw through is running, on the desktop. It may
 * still be starting with the app, so it gets a few tries.
 */
export function useAgentBridge(): Readonly<Ref<boolean>> {
  const running = ref(false)
  if (!IS_TAURI) return running

  onMounted(async () => {
    for (let attempt = 1; attempt <= ATTEMPTS && !running.value; attempt++) {
      if (attempt > 1) await promiseTimeout(PAUSE_MS)
      running.value = await answers()
    }
  })
  return running
}
