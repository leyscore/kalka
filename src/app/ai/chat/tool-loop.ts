import { useEventListener } from '@vueuse/core'
import {
  createUIMessageStream,
  DirectChatTransport,
  stepCountIs,
  ToolLoopAgent,
  type ChatTransport,
  type LanguageModel,
  type LanguageModelUsage,
  type Tool,
  type ToolExecutionOptions,
  type UIMessage
} from 'ai'

import type { AIProviderID } from '@kalka/core/constants'
import { ALL_TOOLS, toolChangesDocument } from '@kalka/core/tools'

import type { DirectAIModelRuntime } from '@/app/ai/models'
import type { AIModelProfile, ThinkingLevel } from '@/app/ai/models/types'
import { createRunPreview } from '@/app/ai/preview/run'
import { toolRefusal, type AgentRights } from '@/app/ai/rights/tools'
import { createAITools, currentRun, endRun, LEAD_LANE, recordStep, startRun } from '@/app/ai/tools'
import { enabledAIToolDefinitions } from '@/app/ai/tools/catalog'
import { aiToolOverrides } from '@/app/ai/tools/preferences'
import type { Run } from '@/app/ai/tools/run'
import { recordModelStepCompleted, type AIDiagnosticContext } from '@/app/diagnostics/events/ai'
import type { EditorStore } from '@/app/editor/active-store'
import { EXTERNAL_MCP_TOOL_PREFIX, externalMCPTools } from '@/app/integrations/mcp/client'
import type { AgentAccess, WebAccess } from '@/app/settings/preferences/choices'
import { countUsage } from '@/app/usage'

import { resumableTransport } from './history/continuation'
import { resolveLanguageModelID } from './model'
import { agentAccess, maxAgentSteps, webAccess } from './preferences'
import { runMetadata, stampRunTimes, usageTokens } from './progress/stats'
import { reasoningCallSettings } from './reasoning'
import SYSTEM_PROMPT from './system-prompt'
import { chatThinkingLevel } from './thinking'
import type { RunRecorder, RunRecording } from './trace/recorder'

/**
 * A narrower tool set for an agent with one job, as a reviewer that looks without editing.
 * `never` names tools it must not have even when they leave the design alone, such as the ones
 * that move the person's view or take comment requests meant for another agent.
 */
export interface AgentToolset {
  /** Only tools that leave the document alone. */
  readOnly: boolean
  /** Tools it has even if Settings leaves them off. */
  also: readonly string[]
  never: readonly string[]
}

/** A model called with a key of the person's, rather than an agent with a sign-in of its own. */
interface DirectModel extends Pick<AIModelProfile, 'maxOutputTokens'> {
  model: LanguageModel
  providerID: AIProviderID
  /** The ID it is asked by, once a typed one has replaced the picked one. */
  effectiveModelID: string
  /** A function, because the person can change the level between two messages. */
  thinkingLevel: () => ThinkingLevel
}

interface ToolLoopTransportOptions extends DirectModel {
  store: EditorStore
  onError?: (error: unknown) => void
  diagnosticContext?: AIDiagnosticContext
  /** Records each run so a saved trace can rebuild its requests. */
  recorder?: RunRecorder
  /** The agent's run lane: the main chat's unless a named agent is talking. */
  lane?: string
  /** The system prompt; a named agent's adds who it is and who else is at work. */
  instructions?: string
  toolset?: AgentToolset
  /** What it may do without asking, for an agent with rights of its own; the chat's otherwise. */
  access?: AgentAccess
  /** Whether it goes online, when that was chosen for it; as the chat does otherwise. */
  web?: WebAccess
}

/** One message's answer, from its sending to its end. */
interface Reply {
  run: Run
  recording?: RunRecording
  /** Hears of each step's tokens, so the chat can count them as they grow. */
  addTokens?: (tokens: number) => void
}

const CACHE_OPTIONS = { anthropic: { cacheControl: { type: 'ephemeral' } } } as const

/** Whether a request asks for its start to be cached, which only Anthropic's models need asking. */
function cachesOnRequest(providerID: AIProviderID, modelID: string): boolean {
  switch (providerID) {
    case 'anthropic':
    case 'anthropic-compatible':
      return true
    case 'openrouter':
    case 'kalka':
      return modelID.startsWith('anthropic/')
    default:
      return false
  }
}

/** Whether a tool is offered to an agent restricted to `toolset`. */
export function offeredInToolset(
  name: string,
  enabled: boolean,
  toolset: AgentToolset | undefined
): boolean {
  if (!toolset) return enabled
  if (toolset.never.includes(name)) return false
  if (toolset.also.includes(name)) return true
  if (!enabled || !toolset.readOnly) return enabled
  const definition = ALL_TOOLS.find((tool) => tool.name === name)
  return definition !== undefined && !toolChangesDocument(definition)
}

/**
 * The tools one request offers, out of all those the history may name: the enabled ones, and
 * those of the outside servers connected in Settings › MCP.
 */
function offeredTools<T>(
  tools: Record<string, T>,
  toolset: AgentToolset | undefined,
  { access, web }: AgentRights
) {
  const enabled = new Set(enabledAIToolDefinitions(aiToolOverrides.value).map(({ name }) => name))
  // A tool set already says what its agent may touch.
  const rights = { access: toolset ? 'ask' : access, web } as const
  const isOffered = (name: string) => {
    if (name.startsWith(EXTERNAL_MCP_TOOL_PREFIX)) {
      return !toolset && (access !== 'read' || externalMCPTools.onlyReads(name))
    }
    const definition = ALL_TOOLS.find((tool) => tool.name === name)
    if (definition && toolRefusal(definition, rights)) return false
    return offeredInToolset(name, enabled.has(name), toolset)
  }
  return Object.fromEntries(Object.entries(tools).filter(([name]) => isOffered(name)))
}

/** What a tool-loop transport takes from a Design model reached through a direct connection. */
export function directModelOptions({
  model,
  role: { connection, profile }
}: DirectAIModelRuntime): DirectModel {
  const { providerID } = connection
  const { modelID, customModelID, maxOutputTokens } = profile
  return {
    providerID,
    model,
    effectiveModelID: resolveLanguageModelID({ providerID, modelID, customModelID }),
    maxOutputTokens,
    thinkingLevel: () => chatThinkingLevel.value
  }
}

function tokenCounts({ inputTokens, outputTokens, inputTokenDetails }: LanguageModelUsage) {
  return {
    inputTokens: inputTokens ?? null,
    outputTokens: outputTokens ?? null,
    cacheReadTokens: inputTokenDetails.cacheReadTokens ?? null,
    cacheWriteTokens: inputTokenDetails.cacheWriteTokens ?? null
  }
}

/** Kalka's own agent: a model called directly, in a loop with the editor's tools. */
export function createToolLoopTransport({
  store,
  onError,
  diagnosticContext = {},
  recorder,
  lane = LEAD_LANE,
  instructions = SYSTEM_PROMPT,
  toolset,
  access,
  web,
  ...direct
}: ToolLoopTransportOptions): ChatTransport<UIMessage> {
  const { providerID, effectiveModelID, maxOutputTokens, thinkingLevel } = direct
  const cache = cachesOnRequest(providerID, effectiveModelID)
  // The reply in progress; a transport sends one message at a time.
  let reply: Reply = { run: currentRun(store, lane) }

  // `write_html` and `render` are drawn before they finish. The preview also moves the agent's
  // cursor, which others in the room can see.
  const preview = createRunPreview(store, lane)
  const tools = createAITools(store, diagnosticContext, lane, preview.html)
  tools.write_html.onInputStart = ({ toolCallId, abortSignal }) =>
    preview.html.start(toolCallId, abortSignal)
  tools.write_html.onInputDelta = ({ toolCallId, inputTextDelta }) =>
    preview.html.delta(toolCallId, inputTextDelta)
  tools.render.onInputStart = ({ toolCallId, abortSignal }) =>
    preview.start(toolCallId, abortSignal)
  tools.render.onInputDelta = ({ toolCallId, inputTextDelta }) =>
    preview.delta(toolCallId, inputTextDelta)
  tools.render.onInputAvailable = ({ toolCallId }: ToolExecutionOptions<unknown>) =>
    preview.finish(toolCallId)

  function requestSettings() {
    const { reasoning, providerOptions } = reasoningCallSettings(providerID, thinkingLevel())
    return {
      reasoning,
      providerOptions:
        cache || providerOptions ? { ...(cache && CACHE_OPTIONS), ...providerOptions } : undefined
    }
  }

  /** Whose use each count is. */
  const used = {
    provider: providerID,
    model: effectiveModelID,
    conversation: diagnosticContext.sessionId ?? null
  }

  const agent = new ToolLoopAgent({
    model: direct.model,
    instructions,
    tools,
    maxOutputTokens,
    // Kept only to fingerprint each step's request for its trace.
    include: { requestMessages: recorder !== undefined },
    prepareCall(options) {
      preview.clear()
      const offered = offeredTools(tools, toolset, {
        access: access ?? agentAccess.value,
        web: web ?? webAccess.value
      })
      reply.recording?.offer(offered)
      return {
        ...options,
        ...requestSettings(),
        maxOutputTokens,
        stopWhen: stepCountIs(currentRun(store, lane).maxSteps),
        // The agent keeps the full catalog for validating history.
        tools: offered
      }
    },
    onStepFinish(step) {
      preview.clear()
      recordStep(store, lane)
      reply.addTokens?.(usageTokens(step.usage))
      reply.recording?.step(step)
      recordModelStepCompleted(
        { provider: providerID, model: effectiveModelID, ...tokenCounts(step.usage) },
        diagnosticContext
      )
      const { cacheReadTokens, cacheWriteTokens, inputTokens, outputTokens } = tokenCounts(
        step.usage
      )
      countUsage({
        ...used,
        input: inputTokens ?? 0,
        output: outputTokens ?? 0,
        cacheRead: cacheReadTokens ?? 0,
        cacheWrite: cacheWriteTokens ?? 0
      })
    },
    onFinish() {
      preview.clear()
      countUsage({ ...used, replies: 1 })
      endRun(store, reply.run, lane)
      reply.recording?.end('completed')
    }
  })

  function fail(error: unknown): string {
    preview.clear()
    endRun(store, reply.run, lane)
    reply.recording?.fail(error)
    onError?.(error)
    return 'The provider rejected the request.'
  }

  function startRecording(run: Run, messages: UIMessage[]): RunRecording | undefined {
    const { sessionId: conversationId, runId } = diagnosticContext
    if (!conversationId || !runId) return undefined
    return recorder?.start({
      conversationId,
      runId,
      model: { provider: providerID, id: effectiveModelID },
      settings: { maxOutputTokens, maxSteps: run.maxSteps, thinking: thinkingLevel(), cache },
      instructions,
      messages
    })
  }

  /** Stopping a reply ends its run without `onFinish`. */
  function stopWith(signal: AbortSignal, stopped: Reply): void {
    const stop = () => {
      if (reply === stopped) preview.clear()
      endRun(store, stopped.run, lane)
      stopped.recording?.end('stopped')
    }
    if (signal.aborted) stop()
    else useEventListener(signal, 'abort', stop, { once: true })
  }

  const loop = new DirectChatTransport({ agent, onError: fail }) as ChatTransport<UIMessage>

  return resumableTransport({
    reconnectToStream: (options) => loop.reconnectToStream(options),
    async sendMessages(options) {
      // The run starts as the message is sent, so a Stop before the model is reached ends it.
      const run = startRun(store, maxAgentSteps.value, effectiveModelID, lane)
      const started: Reply = { run, recording: startRecording(run, options.messages) }
      reply = started
      if (options.abortSignal) stopWith(options.abortSignal, started)
      // Outside servers join the catalog before the request, so the agent can read from them.
      await externalMCPTools.sync(tools as Record<string, Tool>)
      return stampRunTimes(
        // `DirectChatTransport` lets a rejected stream escape; here it becomes an error part of the
        // reply.
        createUIMessageStream<UIMessage>({
          async execute({ writer }) {
            let tokens = 0
            started.addTokens = (added) => {
              tokens += added
              writer.write({ type: 'message-metadata', messageMetadata: runMetadata({ tokens }) })
            }
            writer.merge(await loop.sendMessages(options))
          },
          onError: fail
        })
      )
    }
  })
}
