import type {
  BackendEvent,
  HarnessBackend,
  HarnessResumeState,
  SessionOptions
} from '../src/backends/types'
import type { HarnessProviderCapability, HarnessSessionConfiguration } from '../src/protocol'
import type { ResumeStateStore } from '../src/session-store'

export const CONFIGURATION: HarnessSessionConfiguration = {
  adapter: 'pi',
  sandbox: 'just-bash',
  model: 'test/model'
}

export const savedBy = (harnessId: string, data = {}): HarnessResumeState => ({
  type: 'resume-session',
  specificationVersion: 'harness-v1',
  harnessId,
  data
})

export class MemoryStore implements ResumeStateStore {
  readonly states = new Map<string, HarnessResumeState>()

  load = async (sessionId: string) => this.states.get(sessionId)
  save = async (sessionId: string, state: HarnessResumeState) => {
    this.states.set(sessionId, state)
  }
  remove = async (sessionId: string) => {
    this.states.delete(sessionId)
  }
}

/** A turn that says the prompt back, and stays open until it is cancelled when told to `wait`. */
async function* echo(prompt: string, signal?: AbortSignal): AsyncIterable<BackendEvent> {
  yield { type: 'text-delta', text: `reply:${prompt}` }
  if (prompt === 'wait') {
    for (;;) {
      if (signal?.aborted) return
      await Bun.sleep(1)
    }
  }
  yield { type: 'finish', finishReason: 'stop' }
}

/** Lists what happens to its sessions. One named `stuck` cannot be stopped. */
export class FakeBackend implements HarnessBackend {
  readonly id = 'pi'
  readonly capabilities: HarnessProviderCapability
  readonly log: string[] = []

  constructor(sessionResume: HarnessProviderCapability['sessionResume'] = 'persistent') {
    this.capabilities = {
      adapter: 'pi',
      sandboxes: ['just-bash'],
      structuredOutput: false,
      sessionResume,
      turnContinuation: true
    }
  }

  async createSession({ sessionId, resumeState }: SessionOptions) {
    this.log.push(`create ${sessionId}`)
    return {
      sessionId,
      isResume: resumeState !== undefined,
      runTurn: echo,
      stop: async () => {
        if (sessionId === 'stuck') throw new Error('will not stop')
        this.log.push(`stop ${sessionId}`)
        return savedBy('pi', { sessionId })
      },
      destroy: async () => {
        this.log.push(`destroy ${sessionId}`)
      }
    }
  }
}
