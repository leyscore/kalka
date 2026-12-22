import type { ChildProcess } from 'node:child_process'
import { on, once } from 'node:events'
import { createInterface } from 'node:readline'
import type { Readable } from 'node:stream'
import { setTimeout as delay } from 'node:timers/promises'

type Child = ChildProcess & { stderr: Readable }

/**
 * Waits until a child process prints the line `marker` on its error stream. The marker comes over
 * a pipe only its parent holds, where an HTTP answer could be that of any program on the port.
 */
export async function childReady(child: Child, marker: string, timeoutMs = 10_000): Promise<void> {
  const settled = new AbortController()
  const { signal } = settled
  const output = createInterface({ input: child.stderr })

  const marked = async () => {
    for await (const [line] of on(output, 'line', { signal })) if (line === marker) return
  }
  const gone = async () => {
    // Rejects by itself when the child could not be started.
    await once(child, 'exit', { signal })
    throw new Error('MCP child exited before readiness acknowledgement')
  }
  const late = async () => {
    await delay(timeoutMs, undefined, { signal })
    throw new Error('MCP child readiness timed out')
  }

  try {
    await Promise.race([marked(), gone(), late()])
  } finally {
    settled.abort()
    output.close()
  }
}
