import { Chat } from '@ai-sdk/vue'
import { useEventListener } from '@vueuse/core'
import { createUIMessageStream, DirectChatTransport, stepCountIs, ToolLoopAgent } from 'ai'
import type {
  ChatTransport,
  FinishReason,
  LanguageModel,
  Tool,
  ToolExecutionOptions,
  UIMessage
} from 'ai'
import type { ComputedRef, Ref } from 'vue'
import { ref } from 'vue'

import { ACP_AGENTS } from '@kalka/core/constants'
import type { ACPAgentID, AIProviderID } from '@kalka/core/constants'
import { ALL_TOOLS, documentSummary, toolChangesDocument } from '@kalka/core/tools'

import { AgentSetupError, assertAgentReady } from '@/app/ai/agents/readiness'
import { classifyAIChatError, type AIChatFailure } from '@/app/ai/chat/failure'
import { resolveLanguageModelID } from '@/app/ai/chat/model'
import { reasoningCallSettings, type AIProviderOptions } from '@/app/ai/chat/reasoning'
import SYSTEM_PROMPT, { CONNECTED_AGENT_PROMPT } from '@/app/ai/chat/system-prompt'
import { chatThinkingLevel } from '@/app/ai/chat/thinking'
import {
  createAIModelRuntime,
  type DirectAIModelRuntime,
  resolveModelConnectionAPIKey
} from '@/app/ai/models'
import type { ThinkingLevel } from '@/app/ai/models/types'
import { createRunPreview } from '@/app/ai/preview/run'
import { createAITools, currentRun, endRun, LEAD_LANE, recordStep, startRun } from '@/app/ai/tools'
import { enabledAIToolDefinitions } from '@/app/ai/tools/catalog'
import { aiToolOverrides } from '@/app/ai/tools/preferences'
import { restAgents } from '@/app/automation/agents'
import { settleAgentComments } from '@/app/comments/agent-run'
import { builtInAgentName } from '@/app/comments/service'
import { diagnosticErrorDetails } from '@/app/diagnostics'
import {
  recordChatCompleted,
  recordChatFailed,
  recordChatStopped,
  recordModelStepCompleted
} from '@/app/diagnostics/events'
import type { AIDiagnosticContext } from '@/app/diagnostics/events/ai'
import type { getActiveEditorStore } from '@/app/editor/active-store'
import { EXTERNAL_MCP_TOOL_PREFIX, externalMCPTools } from '@/app/integrations/mcp/client'

import { resumableTransport } from './history/continuation'
import { updateMessage } from './metadata'
import { maxAgentSteps } from './preferences'
import { runMetadata, stampRunTimes, usageTokens } from './progress/stats'
import { settleMessage } from './settle'
import { createRunRecorder } from './trace/recorder'
import type { RunRecorder, RunRecording } from './trace/recorder'
import { createTraceStore } from './trace/store'

type EditorStore = ReturnType<typeof getActiveEditorStore>

type ChatSessionOptions = {
  isConfigured: ComputedRef<boolean>
  isACPProvider: ComputedRef<boolean>
  isHarnessProvider: ComputedRef<boolean>
  providerID: Ref<AIProviderID>
  credentialsReady: Promise<void>
  getActiveEditorStore: () => EditorStore
  /** Where the latest reply's failure shows; the caller may own it before this module loads. */
  failure?: Ref<AIChatFailure | null>
}

export type ToolLoopTransportOptions = {
  store: EditorStore
  providerID: AIProviderID
  model: LanguageModel
  effectiveModelID: string
  maxOutputTokens: number
  /** Read per request, so the composer's level applies to the next message. */
  thinkingLevel: () => ThinkingLevel
  onError?: (error: unknown) => void
  diagnosticContext?: AIDiagnosticContext
  /** Records each run so a saved trace can rebuild its requests. */
  recorder?: RunRecorder
  /** The agent's run lane: the main chat's unless a named agent is talking. */
  lane?: string
  /** The system prompt; a named agent's adds who it is and who else is at work. */
  instructions?: string
  /**
   * Narrows what the agent may call, as a reviewer that looks without editing: only tools that
   * leave the document alone, plus the ones named in `also` even if Settings leaves them off.
   */
  toolset?: AgentToolset
}

/**
 * A narrower tool set for an agent with one job; see {@link ToolLoopTransportOptions}. `never`
 * names tools it must not have even when they leave the design alone, such as the ones that move
 * the person's view or take comment requests meant for another agent.
 */
export type AgentToolset = {
  readOnly: boolean
  also: readonly string[]
  never: readonly string[]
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
  if (!enabled) return false
  if (!toolset.readOnly) return true
  const def = ALL_TOOLS.find((tool) => tool.name === name)
  return def !== undefined && !toolChangesDocument(def)
}

const ANTHROPIC_CACHE_CONTROL = {
  anthropic: { cacheControl: { type: 'ephemeral' } }
} as const

function supportsAnthropicCaching(providerID: AIProviderID, modelID: string): boolean {
  return (
    providerID === 'anthropic' ||
    providerID === 'anthropic-compatible' ||
    ((providerID === 'openrouter' || providerID === 'kalka') && modelID.startsWith('anthropic/'))
  )
}

function mergeProviderOptions(
  cacheOptions: typeof ANTHROPIC_CACHE_CONTROL | undefined,
  reasoningOptions: AIProviderOptions | undefined
): AIProviderOptions | undefined {
  if (!cacheOptions && !reasoningOptions) return undefined
  return { ...cacheOptions, ...reasoningOptions }
}

function callSettings(
  providerID: AIProviderID,
  cacheOptions: typeof ANTHROPIC_CACHE_CONTROL | undefined,
  thinkingLevel: ThinkingLevel
) {
  const { reasoning, providerOptions } = reasoningCallSettings(providerID, thinkingLevel)
  return { reasoning, providerOptions: mergeProviderOptions(cacheOptions, providerOptions) }
}

export async function createACPTransport(
  providerID: AIProviderID,
  onError?: (error: unknown) => void,
  /** The document the agent works on: the HTML it writes in its reply is drawn there. */
  store?: EditorStore
) {
  const agentId = providerID.replace('acp:', '') as ACPAgentID
  const agentDef = ACP_AGENTS.find((a) => a.id === agentId)
  if (!agentDef) throw new Error(`Unknown ACP agent: ${agentId}`)

  const { ACPChatTransport } = await import('@/app/ai/acp/transport')
  const { homeDir } = await import('@tauri-apps/api/path')
  return new ACPChatTransport({
    agentDef,
    cwd: await homeDir(),
    onError,
    replyHTML: store ? createRunPreview(store).html : undefined,
    documentState: store
      ? () =>
          JSON.stringify(
            documentSummary(store.graph, store.state.currentPageId, [...store.state.selectedIds])
          )
      : undefined
  })
}

/** What a tool-loop transport takes from a Design model reached through a direct connection. */
export function directModelOptions(runtime: DirectAIModelRuntime) {
  const { connection, profile } = runtime.role
  return {
    providerID: connection.providerID,
    model: runtime.model,
    effectiveModelID: resolveLanguageModelID({
      providerID: connection.providerID,
      modelID: profile.modelID,
      customModelID: profile.customModelID
    }),
    maxOutputTokens: profile.maxOutputTokens,
    thinkingLevel: () => chatThinkingLevel.value
  }
}

export function createToolLoopTransport({
  store,
  providerID,
  model,
  effectiveModelID,
  maxOutputTokens,
  thinkingLevel,
  onError,
  diagnosticContext = {},
  recorder,
  lane = LEAD_LANE,
  instructions = SYSTEM_PROMPT,
  toolset
}: ToolLoopTransportOptions) {
  // The reply in progress; a transport sends one message at a time.
  let run = currentRun(store, lane)
  // While JSX streams, the chat's agent moves through the elements as they appear, here and
  // on the screens of everyone else in the room.
  const preview = createRunPreview(store, lane)
  const tools = createAITools(store, diagnosticContext, lane, preview.html)
  const htmlTool = tools.write_html
  htmlTool.onInputStart = ({ toolCallId, abortSignal }) =>
    preview.html.start(toolCallId, abortSignal)
  htmlTool.onInputDelta = ({ toolCallId, inputTextDelta }) =>
    preview.html.delta(toolCallId, inputTextDelta)
  const renderTool = tools.render
  renderTool.onInputStart = ({ toolCallId, abortSignal }) => preview.start(toolCallId, abortSignal)
  renderTool.onInputDelta = ({ toolCallId, inputTextDelta }) =>
    preview.delta(toolCallId, inputTextDelta)
  renderTool.onInputAvailable = ({ toolCallId }: ToolExecutionOptions<unknown>) =>
    preview.finish(toolCallId)
  const cacheProviderOptions = supportsAnthropicCaching(providerID, effectiveModelID)
    ? ANTHROPIC_CACHE_CONTROL
    : undefined
  let recording: RunRecording | undefined
  // The reply in progress hears of each step's tokens, so the chat can count them as they grow.
  let reportTokens: ((tokens: number) => void) | null = null
  const agent = new ToolLoopAgent({
    model,
    instructions,
    tools,
    maxOutputTokens,
    // Kept only to fingerprint each step's request for its trace.
    include: { requestMessages: recorder !== undefined },
    prepareCall: (options) => {
      const enabledNames = new Set(
        enabledAIToolDefinitions(aiToolOverrides.value).map((tool) => tool.name)
      )
      preview.clear()
      // Keep the full catalog for validating history; offer only enabled tools to this request,
      // and the tools of the outside servers connected in Settings › MCP.
      const offered = Object.fromEntries(
        Object.entries(tools).filter(([name]) =>
          name.startsWith(EXTERNAL_MCP_TOOL_PREFIX)
            ? !toolset
            : offeredInToolset(name, enabledNames.has(name), toolset)
        )
      )
      recording?.offer(offered)
      return {
        ...options,
        stopWhen: stepCountIs(currentRun(store, lane).maxSteps),
        tools: offered,
        maxOutputTokens,
        ...callSettings(providerID, cacheProviderOptions, thinkingLevel())
      }
    },
    onFinish: () => {
      preview.clear()
      endRun(store, run, lane)
      recording?.end('completed')
    },
    onStepFinish: (step) => {
      const { usage } = step
      preview.clear()
      recordStep(store, lane)
      reportTokens?.(usageTokens(usage))
      recording?.step(step)
      recordModelStepCompleted(
        {
          provider: providerID,
          model: effectiveModelID,
          inputTokens: usage.inputTokens ?? null,
          outputTokens: usage.outputTokens ?? null,
          cacheReadTokens: usage.inputTokenDetails.cacheReadTokens ?? null,
          cacheWriteTokens: usage.inputTokenDetails.cacheWriteTokens ?? null
        },
        diagnosticContext
      )
    }
  })

  function handleError(error: unknown): string {
    preview.clear()
    endRun(store, run, lane)
    recording?.fail(error)
    onError?.(error)
    return 'The provider rejected the request.'
  }
  const transport = new DirectChatTransport({
    agent,
    onError: handleError
  }) as ChatTransport<UIMessage>
  return resumableTransport({
    reconnectToStream: (options) => transport.reconnectToStream(options),
    async sendMessages(options) {
      // The run starts as the message is sent, so a Stop before the model is reached ends it.
      const started = startRun(store, maxAgentSteps.value, effectiveModelID, lane)
      run = started
      const { sessionId, runId } = diagnosticContext
      const startedRecording =
        sessionId && runId
          ? recorder?.start({
              conversationId: sessionId,
              runId,
              model: { provider: providerID, id: effectiveModelID },
              settings: {
                maxOutputTokens,
                maxSteps: started.maxSteps,
                thinking: thinkingLevel(),
                cache: cacheProviderOptions !== undefined
              },
              instructions,
              messages: options.messages
            })
          : undefined
      recording = startedRecording
      // Stopping a reply ends the run without onFinish.
      const stop = () => {
        if (run === started) preview.clear()
        endRun(store, started, lane)
        startedRecording?.end('stopped')
      }
      const { abortSignal } = options
      if (abortSignal?.aborted) stop()
      else if (abortSignal) useEventListener(abortSignal, 'abort', stop)
      // Outside servers join the catalog before the request, so the agent can read from them.
      await externalMCPTools.sync(tools as Record<string, Tool>)
      // DirectChatTransport handles error chunks, but not a rejected underlying stream.
      let tokens = 0
      const stream = createUIMessageStream<UIMessage>({
        execute: async ({ writer }) => {
          reportTokens = (stepTokens) => {
            if (run !== started) return
            tokens += stepTokens
            writer.write({ type: 'message-metadata', messageMetadata: runMetadata({ tokens }) })
          }
          writer.merge(await transport.sendMessages(options))
        },
        onError: handleError
      })
      return stampRunTimes(stream)
    }
  })
}

/**
 * A reply that ended unfinished is settled once its last edit landed, so it no longer reads as
 * running and the model learns which of its calls changed the document.
 */
export async function settleEndedReply(
  chat: Chat<UIMessage>,
  store: EditorStore,
  messageId: string,
  stopped: boolean,
  lane = LEAD_LANE
): Promise<void> {
  const run = currentRun(store, lane)
  await run.settled()
  updateMessage(chat, messageId, (message) =>
    settleMessage(message, { stopped, changed: (toolCallId) => run.changedCalls.has(toolCallId) })
  )
}

export type ChatSessionManager = ReturnType<typeof createChatSessionManager>

export function createChatSessionManager({
  isConfigured,
  isACPProvider,
  isHarnessProvider,
  providerID,
  credentialsReady,
  getActiveEditorStore,
  failure = ref<AIChatFailure | null>(null)
}: ChatSessionOptions) {
  let transportDirty = false
  let currentChatStore: EditorStore | null = null
  const currentChatMessages = new WeakMap<EditorStore, UIMessage[]>()
  let chat: Chat<UIMessage> | null = null
  let acpTransportInstance: { destroy(): Promise<void> } | null = null
  let harnessTransportInstance: { stop(): Promise<void> } | null = null
  let overrideTransport: (() => ChatTransport<UIMessage>) | null = null
  let activeProviderError: unknown = null
  const runRecorder = createRunRecorder(createTraceStore())

  function captureProviderError(error: unknown): void {
    activeProviderError ??= error
  }

  function handleChatFinish(
    context: AIDiagnosticContext,
    {
      finishReason,
      isAbort,
      isDisconnect,
      isError
    }: {
      finishReason?: FinishReason
      isAbort: boolean
      isDisconnect: boolean
      isError: boolean
    }
  ): void {
    if (isAbort) recordChatStopped(context)
    else if (!isDisconnect && !isError) {
      recordChatCompleted({ finishReason: finishReason ?? null }, context)
    }
  }

  function clearFailure(): void {
    activeProviderError = null
    failure.value = null
  }

  function markTransportDirty() {
    transportDirty = true
  }

  async function destroyAgentTransports(): Promise<void> {
    const acp = acpTransportInstance
    const harness = harnessTransportInstance
    acpTransportInstance = null
    harnessTransportInstance = null
    const results = await Promise.allSettled([acp?.destroy(), harness?.stop()])
    const errors = results
      .filter((result) => result.status === 'rejected')
      .map((result) => result.reason)
    if (errors.length) throw new AggregateError(errors, 'Agent transport teardown failed')
  }

  async function createActiveACPTransport(store: EditorStore) {
    await destroyAgentTransports()
    await assertAgentReady('acp')
    const transport = await createACPTransport(providerID.value, captureProviderError, store)
    acpTransportInstance = transport
    // The agent starts now, before the first message needs it.
    transport.warm()
    return transport as ChatTransport<UIMessage>
  }

  async function createActiveHarnessTransport(sessionId: string) {
    await destroyAgentTransports()
    const runtime = await createAIModelRuntime('design')
    if (runtime?.kind !== 'harness') throw new Error('The Design agent is not configured for Pi')
    await assertAgentReady('pi')
    const [{ HarnessChatTransport }, { buildPiMCPServers }, { readPiAccount }] = await Promise.all([
      import('@/app/ai/harness/transport'),
      import('@/app/integrations/mcp'),
      import('@/app/ai/harness/pi-settings')
    ])
    // A saved key is an AI Gateway key; without one, Pi uses the CLI's own sign-in.
    const apiKey = await resolveModelConnectionAPIKey(runtime.role.connection.id)
    const account = apiKey ? null : await readPiAccount()
    const model =
      runtime.role.profile.customModelID ||
      runtime.role.profile.modelID ||
      account?.defaultModel ||
      ''
    if (!apiKey && !account?.signedIn) throw new AgentSetupError('pi-sign-in')
    if (!model) throw new AgentSetupError('pi-model')
    const transport = new HarnessChatTransport(
      sessionId,
      {
        adapter: 'pi',
        sandbox: 'just-bash',
        model,
        settings: {
          ...(runtime.role.profile.thinkingLevel !== 'default' && {
            thinkingLevel: runtime.role.profile.thinkingLevel
          }),
          permissionMode: runtime.role.profile.harnessPermissionMode ?? 'allow-edits'
        },
        instructions: CONNECTED_AGENT_PROMPT,
        mcpServers: await buildPiMCPServers()
      },
      apiKey
        ? { KALKA_HARNESS_API_KEY: apiKey }
        : { KALKA_HARNESS_AGENT_DIR: account?.agentDir ?? '' }
    )
    harnessTransportInstance = transport
    return transport as ChatTransport<UIMessage>
  }

  async function createTransport(store: EditorStore, diagnosticContext: AIDiagnosticContext) {
    if (overrideTransport) return overrideTransport()

    await destroyAgentTransports()

    const runtime = await createAIModelRuntime('design')
    if (runtime?.kind !== 'direct') {
      throw new Error('The Design model is not configured for direct API access')
    }
    return createToolLoopTransport({
      store,
      ...directModelOptions(runtime),
      onError: captureProviderError,
      diagnosticContext,
      recorder: runRecorder
    })
  }

  async function ensureChat(
    initialMessages?: UIMessage[],
    sessionId: string = crypto.randomUUID()
  ): Promise<Chat<UIMessage> | null> {
    await credentialsReady
    if (!isConfigured.value) return null

    const store = getActiveEditorStore()
    if (currentChatStore && chat) {
      currentChatMessages.set(currentChatStore, chat.messages)
    }

    if (!chat || transportDirty || currentChatStore !== store) {
      const messages = initialMessages ?? currentChatMessages.get(store)
      const diagnosticContext: AIDiagnosticContext = { sessionId, runId: crypto.randomUUID() }
      let transport: ChatTransport<UIMessage>
      // An ACP or Pi chat's tool calls show as an agent of that kind (`src/app/automation/agents.ts`).
      let agentKind: 'acp' | 'harness' | null = null
      if (isACPProvider.value) {
        agentKind = 'acp'
        transport = await createActiveACPTransport(store)
      } else if (isHarnessProvider.value) {
        agentKind = 'harness'
        transport = await createActiveHarnessTransport(sessionId)
      } else {
        transport = await createTransport(store, diagnosticContext)
      }
      const created: Chat<UIMessage> = new Chat<UIMessage>({
        transport: {
          sendMessages: (options) => {
            diagnosticContext.runId = crypto.randomUUID()
            return transport.sendMessages(options)
          },
          reconnectToStream: (options) => transport.reconnectToStream(options)
        },
        messages,
        onError: (error) => {
          const reportedError = activeProviderError ?? error
          activeProviderError = null
          failure.value = classifyAIChatError(reportedError)
          const { errorName, errorCode, message, stack } = diagnosticErrorDetails(reportedError)
          recordChatFailed({ errorName, errorCode, message, stack }, diagnosticContext)
        },
        onFinish: (event) => {
          handleChatFinish(diagnosticContext, event)
          // Comments this reply worked on get its answer, or show that it stopped.
          if (
            settleAgentComments(store.graph, {
              failed: event.isAbort || event.isDisconnect || event.isError,
              message: event.message,
              agentName: builtInAgentName(store)
            }).length > 0
          )
            store.requestRender()
          // The reply is over, however it ended; its agent rests instead of waiting it out.
          if (agentKind) restAgents(agentKind)
          if (event.isAbort || event.isDisconnect || event.isError) {
            void settleEndedReply(created, store, event.message.id, event.isAbort)
          }
        }
      })
      chat = created
      currentChatStore = store
      transportDirty = false
    }
    return chat
  }

  async function resetChat() {
    if (currentChatStore) currentChatMessages.delete(currentChatStore)
    await destroyAgentTransports()
    failure.value = null
    chat = null
    currentChatStore = null
    transportDirty = false
  }

  function setOverrideTransport(factory: (() => ChatTransport<UIMessage>) | null) {
    overrideTransport = factory
    markTransportDirty()
  }

  return { ensureChat, resetChat, markTransportDirty, setOverrideTransport, failure, clearFailure }
}
