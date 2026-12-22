import type { BrowserRPCBridge } from '#mcp/browser-rpc'

const LONGEST_TIMER_MS = 2_147_483_647

/** Refuses a timeout that `setTimeout` would silently turn into something else. */
export function checkTimeout(name: string, timeoutMs: number | undefined): void {
  if (timeoutMs === undefined) return
  if (!Number.isSafeInteger(timeoutMs)) throw new RangeError(`${name} must be a safe integer`)
  if (timeoutMs < 0 || timeoutMs > LONGEST_TIMER_MS) {
    throw new RangeError(`${name} must be in the range 0–${LONGEST_TIMER_MS}`)
  }
}

/**
 * Calls `stop` once no app has been attached for `graceMs`, counted from now and again from each
 * disconnection, so a server the app started survives a reload but not a crash.
 */
export function stopWithoutApp(
  bridge: BrowserRPCBridge,
  graceMs: number,
  stop: () => Promise<void>
): void {
  let timer: ReturnType<typeof setTimeout> | undefined
  const unsubscribe = bridge.subscribeConnectionChange((connected) => {
    clearTimeout(timer)
    if (connected) return
    timer = setTimeout(() => {
      unsubscribe()
      stop().catch((error) => {
        console.error('[MCP] Watchdog: failed to close orphaned (no_app) server:', error)
      })
    }, graceMs).unref()
  })
}
