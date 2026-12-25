import { ndJsonStream, type AnyMessage } from '@agentclientprotocol/sdk'
import { noop } from 'es-toolkit'

import { spawnACPProcess } from '@/app/ai/acp/process'
import { AgentExitedError } from '@/app/ai/agents/exited'
import { createDeferred, type Deferred } from '@/app/runtime/deferred'
import { APP_VERSION } from '@/app/runtime/version'

/** The person's own Codex, answering through the server it offers to other apps. */
export interface Codex {
  request: (method: string, params: object) => Promise<unknown>
  /** Told what happens between answers. */
  onNotification: (method: string, params: unknown) => void
  /** Fails once Codex is gone; never settles otherwise. */
  exited: Promise<never>
  close: () => Promise<void>
}

/** The command line, which the desktop shell's allowlist pins. */
export const CODEX_SERVER = { command: 'codex', args: ['app-server'] }

const NOT_SUPPORTED = { code: -32601, message: 'Kalka does not answer this' }

/** Starts Codex and greets it; fails when it is not on this computer. */
export async function openCodex(): Promise<Codex> {
  let closing = false
  const { child, input, output } = await spawnACPProcess({
    ...CODEX_SERVER,
    logId: 'codex-server',
    destroying: () => closing,
    onUnexpectedClose: noop
  })
  const { readable, writable } = ndJsonStream(input, output)
  const writer = writable.getWriter()
  const waiting = new Map<unknown, Deferred<unknown>>()

  const gone = createDeferred<never>()
  gone.promise.catch(noop)

  const codex: Codex = {
    async request(method, params) {
      const id = waiting.size + 1
      const answer = createDeferred<unknown>()
      waiting.set(id, answer)
      await writer.write({ jsonrpc: '2.0', id, method, params })
      return Promise.race([answer.promise, gone.promise])
    },
    onNotification: noop,
    exited: gone.promise,
    async close() {
      closing = true
      await child.kill().catch(noop)
    }
  }

  function receive(message: AnyMessage): void {
    if ('method' in message) {
      if ('id' in message) {
        // It asks for a leave we never give.
        void writer.write({ jsonrpc: '2.0', id: message.id, error: NOT_SUPPORTED })
      } else codex.onNotification(message.method, message.params)
      return
    }
    const answer = waiting.get(message.id)
    if ('error' in message) answer?.reject(new Error(message.error.message))
    else answer?.resolve(message.result)
  }

  void readable
    .pipeTo(new WritableStream({ write: receive }))
    .catch(noop)
    .finally(() => gone.reject(new AgentExitedError()))

  try {
    await codex.request('initialize', {
      clientInfo: { name: 'kalka', title: 'Kalka', version: APP_VERSION },
      capabilities: null
    })
    await writer.write({ jsonrpc: '2.0', method: 'initialized' })
    return codex
  } catch (error) {
    await codex.close()
    throw error
  }
}
