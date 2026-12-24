import type { BackendEvent, BackendSession, HarnessBackend, SessionOptions } from './backends/types'
import type { HarnessSessionConfiguration, JSONValue } from './protocol'
import type { ResumeStateStore } from './session-store'

type NewSession = Pick<SessionOptions, 'sessionId' | 'signal'> & {
  configuration: HarnessSessionConfiguration
}

/** Something to do in a session, which `signal` cuts short. */
interface Turn {
  sessionId: string
  prompt: string
  signal?: AbortSignal
}

/** Runs sessions of any backend, one turn at a time in each, and keeps what resumes them. */
export class HarnessSessionService {
  readonly #backends: ReadonlyMap<string, HarnessBackend>
  readonly #store: ResumeStateStore
  readonly #sessions = new Map<string, BackendSession>()
  /** What cancels the turn a session is running. */
  readonly #turns = new Map<string, AbortController>()
  readonly #cancelled = new Set<string>()

  constructor(backends: ReadonlyMap<string, HarnessBackend>, store: ResumeStateStore) {
    this.#backends = backends
    this.#store = store
  }

  capabilities(): JSONValue {
    return Array.from(this.#backends.values(), ({ capabilities }) => ({
      ...capabilities,
      sandboxes: [...capabilities.sandboxes]
    }))
  }

  async createSession({ sessionId, configuration, signal }: NewSession) {
    if (this.#sessions.has(sessionId))
      throw new Error(`Harness session already active: ${sessionId}`)
    const { adapter } = configuration
    const backend = this.#backends.get(adapter)
    if (!backend) throw new Error(`Harness adapter is unavailable: ${adapter}`)
    const resumeState = await this.#takeState(sessionId, backend)
    const session = await backend.createSession({ sessionId, configuration, resumeState, signal })
    this.#sessions.set(sessionId, session)
    return { isResume: session.isResume }
  }

  /**
   * The saved state a backend can use. One that resumes only while it runs, as Pi does with its
   * sandbox in memory, would fail on it at every later start, so its state is dropped instead.
   */
  async #takeState(sessionId: string, { id, capabilities }: HarnessBackend) {
    const state = await this.#store.load(sessionId)
    // Another backend's state stays where it is, for that backend.
    if (state && state.harnessId !== id)
      throw new Error(`Harness state belongs to ${state.harnessId}, not ${id}`)
    if (capabilities.sessionResume === 'persistent') return state
    await this.#store.remove(sessionId)
    return undefined
  }

  async *runTurn({ sessionId, prompt, signal }: Turn): AsyncIterable<BackendEvent> {
    const session = this.#active(sessionId)
    if (this.#turns.has(sessionId)) throw new Error(`Harness turn already active: ${sessionId}`)
    const turn = new AbortController()
    this.#turns.set(sessionId, turn)
    const both = signal ? AbortSignal.any([turn.signal, signal]) : turn.signal
    try {
      yield* session.runTurn(prompt, both)
    } finally {
      this.#turns.delete(sessionId)
      if (both.aborted) this.#cancelled.add(sessionId)
      else this.#cancelled.delete(sessionId)
    }
  }

  /** Whether the session's last turn was cut short, which its stream does not say. */
  lastTurnCancelled(sessionId: string): boolean {
    return this.#cancelled.has(sessionId)
  }

  cancelTurn(sessionId: string): void {
    this.#active(sessionId)
    this.#turns.get(sessionId)?.abort()
  }

  async stopSession(sessionId: string): Promise<void> {
    await this.#store.save(sessionId, await this.#active(sessionId).stop())
    this.#forget(sessionId)
  }

  async destroySession(sessionId: string): Promise<void> {
    await this.#active(sessionId).destroy()
    await this.#store.remove(sessionId)
    this.#forget(sessionId)
  }

  /** Stops every session it can, then reports all the ones that would not stop. */
  async shutdown(): Promise<void> {
    const stops = Array.from(this.#sessions.keys(), (sessionId) => this.stopSession(sessionId))
    const failures = (await Promise.allSettled(stops)).filter((stop) => stop.status === 'rejected')
    if (failures.length === 0) return
    throw new AggregateError(
      failures.map((failure) => failure.reason),
      'Harness shutdown failed'
    )
  }

  #active(sessionId: string): BackendSession {
    const session = this.#sessions.get(sessionId)
    if (!session) throw new Error(`Harness session is not active: ${sessionId}`)
    return session
  }

  #forget(sessionId: string): void {
    this.#sessions.delete(sessionId)
    this.#cancelled.delete(sessionId)
  }
}
