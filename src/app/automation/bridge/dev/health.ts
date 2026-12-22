import { setTimeout as delay } from 'node:timers/promises'

const PROBES = 200
const BETWEEN_PROBES_MS = 50
const PROBE_TIMEOUT_MS = 2000

interface HealthWait {
  fetcher?: typeof fetch
  /** Throws once the server is known to be gone, which ends the wait. */
  assertRunning?: () => void
}

/**
 * Waits until the MCP server behind the WebSocket address `browserURL` answers its health check.
 * Portless answers in its place until it is up, so any other answer only means not yet.
 */
export async function untilHealthy(browserURL: string, wait: HealthWait = {}): Promise<void> {
  const { fetcher = fetch, assertRunning = () => undefined } = wait
  const url = `${browserURL.replace(/^ws/, 'http')}/health`
  let refusal: unknown
  const probe = async () => {
    refusal = undefined
    const signal = AbortSignal.timeout(PROBE_TIMEOUT_MS)
    const answer = await fetcher(url, { signal }).catch((error: unknown) => void (refusal = error))
    return answer?.ok === true
  }

  for (let left = PROBES; left > 0; left--) {
    assertRunning()
    const healthy = await probe()
    assertRunning()
    if (healthy) return
    await delay(BETWEEN_PROBES_MS)
  }
  if (refusal) console.warn(`[MCP] Health check failed at ${url}`, refusal)
  throw new Error(`MCP server did not become healthy at ${url}`)
}
