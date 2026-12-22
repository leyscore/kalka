import { createPi } from '@ai-sdk/harness-pi'
import type { PiAuthenticationMode, PiHarnessSettings } from '@ai-sdk/harness-pi'
import { HarnessAgent } from '@ai-sdk/harness/agent'
import type { HarnessAgentResumeSessionState, HarnessAgentSession } from '@ai-sdk/harness/agent'
import { createJustBashSandbox } from '@ai-sdk/sandbox-just-bash'
import type { TextStreamPart, ToolSet } from 'ai'

import type { HarnessProviderCapability, JSONValue } from '../protocol'
import type {
  BackendEvent,
  BackendSession,
  HarnessBackend,
  HarnessResumeState,
  SessionOptions
} from './types'

type PiThinkingLevel = NonNullable<PiHarnessSettings['thinkingLevel']>
type PermissionMode = 'allow-all' | 'allow-reads' | 'allow-edits'

/** What sessions use where their own configuration says nothing. */
export interface PiHarnessBackendOptions {
  /** Used before `apiKey`. */
  auth?: PiAuthenticationMode
  /** An AI Gateway key, given to the sessions without touching this process's environment. */
  apiKey?: string
  agentDir?: string
  model?: string
  thinkingLevel?: PiThinkingLevel
  permissionMode?: PermissionMode
  instructions?: string
  mcpServers?: Record<string, unknown>
}

/** What a tool took or gave, or null when JSON has no way to say it. */
function toJSON(value: unknown): JSONValue {
  try {
    const copy = structuredClone(value) as JSONValue | undefined
    JSON.stringify(copy)
    return copy ?? null
  } catch {
    return null
  }
}

/** The event a host hears for a part of the agent's stream; most parts are the agent's own. */
function toEvent(part: TextStreamPart<ToolSet>): BackendEvent | null {
  switch (part.type) {
    case 'text-delta':
    case 'reasoning-delta':
      return { type: part.type, text: part.text }
    case 'tool-call': {
      const { type, toolCallId, toolName, input } = part
      return { type, toolCallId, toolName, input: toJSON(input) }
    }
    case 'tool-result': {
      const { type, toolCallId, toolName, output } = part
      return { type, toolCallId, toolName, output: toJSON(output) }
    }
    case 'finish':
      return { type: part.type, finishReason: part.finishReason }
    case 'error': {
      const { type, error } = part
      return { type, message: error instanceof Error ? error.message : String(error) }
    }
    default:
      return null
  }
}

function openSession(agent: HarnessAgent, session: HarnessAgentSession): BackendSession {
  return {
    sessionId: session.sessionId,
    isResume: session.isResume,
    async *runTurn(prompt, abortSignal) {
      const { fullStream } = await agent.stream({ session, prompt, abortSignal })
      for await (const part of fullStream) {
        const event = toEvent(part)
        if (event) yield event
      }
    },
    stop: async () => (await session.stop()) as HarnessResumeState,
    destroy: async () => {
      await session.destroy()
    }
  }
}

/** What an app may ask of Pi. Its sessions live in memory, so they end with the process. */
export const PI_CAPABILITIES: HarnessProviderCapability = {
  adapter: 'pi',
  sessionResume: 'live-process',
  turnContinuation: true,
  structuredOutput: false,
  sandboxes: ['just-bash']
}

/** Pi, with its tools acting on a file system and a shell kept in this process's memory. */
export class PiHarnessBackend implements HarnessBackend {
  readonly id = 'pi'
  readonly capabilities = PI_CAPABILITIES

  readonly #defaults: PiHarnessBackendOptions

  constructor(defaults: PiHarnessBackendOptions = {}) {
    this.#defaults = defaults
  }

  async createSession({ sessionId, configuration, resumeState, signal }: SessionOptions) {
    if (!configuration) throw new Error('Harness configuration is required')
    const defaults = this.#defaults
    const setting = <Value extends string>(name: string, fallback: Value | undefined) => {
      const value = configuration.settings?.[name]
      return typeof value === 'string' ? (value as Value) : fallback
    }
    const gateway = defaults.apiKey ? { AI_GATEWAY_API_KEY: defaults.apiKey } : undefined
    const agent = new HarnessAgent({
      harness: createPi({
        auth: defaults.auth ?? gateway,
        agentDir: defaults.agentDir,
        thinkingLevel: setting('thinkingLevel', defaults.thinkingLevel),
        mcpServers: configuration.mcpServers ?? defaults.mcpServers
      }),
      model: configuration.model,
      instructions: configuration.instructions ?? defaults.instructions,
      permissionMode: setting('permissionMode', defaults.permissionMode) ?? 'allow-edits',
      sandbox: createJustBashSandbox({ cwd: '/workspace' }),
      sandboxConfig: { workDir: 'workspace' }
    })
    const session = await agent.createSession({
      sessionId,
      ...(resumeState && { resumeFrom: resumeState as HarnessAgentResumeSessionState }),
      ...(signal && { abortSignal: signal })
    })
    return openSession(agent, session)
  }
}
