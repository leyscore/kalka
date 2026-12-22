import type { ChatTransport, UIMessage, UIMessageChunk } from 'ai'

import type { HarnessSessionConfiguration, HarnessSidecarMessage } from '@kalka/harness'

import { AgentExitedError } from '@/app/ai/agents/exited'
import { stampRunTimes } from '@/app/ai/chat/progress/stats'
import { createDeferred, type Deferred } from '@/app/runtime/deferred'

import { spawnHarnessProcess, type HarnessProcess } from './process'
import { createHarnessReply, type HarnessReply } from './reply'

type SendOptions = Parameters<ChatTransport<UIMessage>['sendMessages']>[0]

function requestID(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

/** The companion keeps the conversation, so a turn sends only what the person wrote last. */
function lastPrompt(messages: UIMessage[]): string {
  const parts = messages.findLast(({ role }) => role === 'user')?.parts ?? []
  return parts.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('\n')
}

async function killQuietly({ child }: HarnessProcess): Promise<void> {
  await child.kill().catch(() => undefined)
}

/** Runs a chat through Pi: one companion process, one session in it, one turn for each message. */
export class HarnessChatTransport implements ChatTransport<UIMessage> {
  private process: HarnessProcess | null = null
  private sessionCreated = false
  private destroyed = false
  /** Session requests waiting for their answer. */
  private readonly requests = new Map<string, Deferred<undefined>>()
  /** Turns the companion has not answered yet, stopped ones included. */
  private readonly turns = new Map<string, HarnessReply>()

  constructor(
    private readonly sessionId: string,
    private readonly configuration: HarnessSessionConfiguration,
    private readonly environment: Record<string, string>,
    private readonly spawnProcess: typeof spawnHarnessProcess = spawnHarnessProcess
  ) {}

  async sendMessages({
    messages,
    abortSignal
  }: SendOptions): Promise<ReadableStream<UIMessageChunk>> {
    const process = await this.ensureProcess()
    if (!this.sessionCreated) {
      await this.request('session.create', { configuration: this.configuration })
      this.sessionCreated = true
    }
    const id = requestID()
    const reply = createHarnessReply(id)
    let cancelled = false
    // Stop cancels the turn, which keeps its session and sandbox. The turn stays listed until the
    // companion answers it, so that answer and any late events are consumed, not misread.
    const cancel = () => {
      if (cancelled) return
      cancelled = true
      this.send(process, requestID(), 'session.cancel').catch(this.fail)
    }
    const stream = new ReadableStream<UIMessageChunk>({
      start: (controller) => {
        reply.open(controller)
        if (abortSignal?.aborted) {
          reply.stop()
          return
        }
        this.turns.set(id, reply)
        const stopTurn = () => {
          // A turn already answered has nothing to stop, and a cancel now would hit the next one.
          if (!this.turns.has(id)) return
          cancel()
          reply.stop()
        }
        abortSignal?.addEventListener('abort', stopTurn, { once: true })
        this.send(process, id, 'session.turn', { prompt: lastPrompt(messages) }).catch(this.fail)
      },
      // As Stop makes it: nothing more is read from this turn.
      cancel() {
        reply.drop()
        cancel()
      }
    })
    return stampRunTimes(stream)
  }

  async reconnectToStream(): Promise<null> {
    return null
  }

  async stop(): Promise<void> {
    if (this.destroyed) return
    try {
      if (this.sessionCreated) await this.request('session.stop')
    } finally {
      // Stopping must never delete resume state, including when saving it fails.
      this.sessionCreated = false
      await this.destroy()
    }
  }

  async destroy(): Promise<void> {
    if (this.destroyed) return
    this.destroyed = true
    const { process, sessionCreated } = this
    this.process = null
    this.sessionCreated = false
    if (process) {
      if (sessionCreated) {
        await this.send(process, requestID(), 'session.destroy').catch(() => undefined)
      }
      await killQuietly(process)
    }
    this.turns.clear()
    this.rejectRequests(new Error('Harness stopped'))
  }

  private send(process: HarnessProcess, id: string, method: string, params?: object) {
    return process.send({ id, method, params: { sessionId: this.sessionId, ...params } })
  }

  private async request(method: string, params?: object): Promise<void> {
    const process = await this.ensureProcess()
    const id = requestID()
    const answer = createDeferred<undefined>()
    this.requests.set(id, answer)
    this.send(process, id, method, params).catch(answer.reject)
    return answer.promise
  }

  private async ensureProcess(): Promise<HarnessProcess> {
    if (this.process) return this.process
    this.destroyed = false
    this.process = await this.spawnProcess({ environment: this.environment })
    void this.readMessages(this.process)
    return this.process
  }

  private async readMessages(process: HarnessProcess): Promise<void> {
    try {
      const reader = process.messages.getReader()
      for (let read = await reader.read(); !read.done; read = await reader.read()) {
        this.receive(read.value)
      }
      // Everything it managed to send was read; what it left unanswered never will be.
      if (this.process === process) this.fail(new AgentExitedError())
    } catch (error) {
      // A process whose messages can no longer be read is given up on, so it must not outlive it.
      await killQuietly(process)
      this.fail(error)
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

  private readonly fail = (reason: unknown): void => {
    if (this.destroyed) return
    const error = reason instanceof Error ? reason : new Error(String(reason))
    this.process = null
    this.sessionCreated = false
    for (const turn of this.turns.values()) turn.fail(error.message)
    this.turns.clear()
    this.rejectRequests(error)
  }

  private rejectRequests(error: Error): void {
    for (const request of this.requests.values()) request.reject(error)
    this.requests.clear()
  }
}
