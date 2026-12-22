import type { UIMessageChunk } from 'ai'

import type { HarnessSessionConfiguration, HarnessSidecarMessage } from '@kalka/harness'

import { AgentExitedError } from '@/app/ai/agents/exited'
import { createDeferred, type Deferred } from '@/app/runtime/deferred'

import type { HarnessProcess } from './process'
import { createHarnessReply, type HarnessReply } from './reply'

function requestID(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

/**
 * One session of the companion that runs Pi, for as long as its process lives. Whatever ends the
 * process ends the conversation, and what still waited for an answer hears of it.
 */
export class HarnessConversation {
  private started = false
  private over = false
  /** Session requests waiting for their answer. */
  private readonly requests = new Map<string, Deferred<undefined>>()
  /** Turns the companion has not answered yet, stopped ones included. */
  private readonly turns = new Map<string, HarnessReply>()

  /** `onLost`: the companion can no longer be talked to, and nobody asked for that. */
  constructor(
    private readonly companion: HarnessProcess,
    private readonly sessionId: string,
    private readonly onLost: () => void
  ) {
    void this.listen()
  }

  /** Creates the session, unless it is there already. */
  async start(configuration: HarnessSessionConfiguration): Promise<void> {
    if (this.started) return
    await this.ask('session.create', { configuration })
    this.started = true
  }

  /** Sends what the person wrote and gives Pi's reply as it comes. */
  turn(prompt: string, stopped?: AbortSignal): ReadableStream<UIMessageChunk> {
    const id = requestID()
    const reply = createHarnessReply(id)
    let cancelled = false
    // Stop cancels the turn, which keeps its session and sandbox. The turn stays listed until the
    // companion answers it, so that answer and any late events are consumed, not misread.
    const cancel = () => {
      if (cancelled) return
      cancelled = true
      this.send(requestID(), 'session.cancel').catch(this.lose)
    }
    const stop = () => {
      // A turn already answered has nothing to stop, and a cancel now would hit the next one.
      if (!this.turns.has(id)) return
      cancel()
      reply.stop()
    }
    return new ReadableStream<UIMessageChunk>({
      start: (controller) => {
        reply.open(controller)
        if (stopped?.aborted) {
          reply.stop()
          return
        }
        this.turns.set(id, reply)
        stopped?.addEventListener('abort', stop, { once: true })
        this.send(id, 'session.turn', { prompt }).catch(this.lose)
      },
      // As Stop makes it: nothing more is read from this turn.
      cancel() {
        reply.drop()
        cancel()
      }
    })
  }

  /** Ends it, keeping what Pi needs to take it up again. Failing to keep that is an error. */
  async stop(): Promise<void> {
    try {
      if (this.started) await this.ask('session.stop')
    } finally {
      await this.close()
    }
  }

  /** Ends it for good, with all that Pi kept of it. */
  async destroy(): Promise<void> {
    if (this.started) await this.send(requestID(), 'session.destroy').catch(() => undefined)
    await this.close()
  }

  private async close(): Promise<void> {
    if (this.over) return
    this.over = true
    await this.kill()
    this.settle(new Error('Harness stopped'), (reply) => reply.stop())
  }

  private readonly lose = (reason: unknown): void => {
    if (this.over) return
    this.over = true
    this.onLost()
    void this.kill()
    const error = reason instanceof Error ? reason : new Error(String(reason))
    this.settle(error, (reply) => reply.fail(error.message))
  }

  private settle(error: Error, end: (reply: HarnessReply) => void): void {
    this.turns.forEach(end)
    this.turns.clear()
    this.requests.forEach(({ reject }) => reject(error))
    this.requests.clear()
  }

  private kill(): Promise<void> {
    return this.companion.child.kill().catch(() => undefined)
  }

  private send(id: string, method: string, params?: object): Promise<void> {
    return this.companion.send({ id, method, params: { sessionId: this.sessionId, ...params } })
  }

  private ask(method: string, params?: object): Promise<undefined> {
    const id = requestID()
    const answer = createDeferred<undefined>()
    this.requests.set(id, answer)
    this.send(id, method, params).catch(answer.reject)
    return answer.promise
  }

  private async listen(): Promise<void> {
    try {
      const reader = this.companion.messages.getReader()
      for (let read = await reader.read(); !read.done; read = await reader.read()) {
        this.receive(read.value)
      }
      // Everything it managed to send was read; what it left unanswered never will be.
      this.lose(new AgentExitedError())
    } catch (error) {
      this.lose(error)
    }
  }

  private receive(message: HarnessSidecarMessage): void {
    const { id } = message
    const turn = this.turns.get(id)
    if (message.type === 'turn.event') {
      turn?.add(message.event)
      return
    }
    const request = this.requests.get(id)
    this.turns.delete(id)
    this.requests.delete(id)
    if (message.error) {
      turn?.fail(message.error)
      request?.reject(new Error(message.error))
    } else {
      turn?.finish()
      request?.resolve(undefined)
    }
  }
}
