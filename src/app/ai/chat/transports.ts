import { Chat } from '@ai-sdk/vue'
import type { ChatTransport, UIMessage } from 'ai'
import { ref, watch, type Ref } from 'vue'

import { ACP_AGENTS, type ACPAgentID, type AIProviderID } from '@kalka/core/constants'
import { documentSummary } from '@kalka/core/tools'

import { agentModelName, type AgentChoice } from '@/app/ai/acp/offer'
import { AgentSetupError, assertAgentReady } from '@/app/ai/agents/readiness'
import {
  createAIModelRuntime,
  designProviderID,
  resolveModelConnectionAPIKey
} from '@/app/ai/models'
import type { ResolvedAIModelRole } from '@/app/ai/models/types'
import { createRunPreview } from '@/app/ai/preview/run'
import { restAgents } from '@/app/automation/agents'
import { builtInAgentName } from '@/app/comments/service'
import { diagnosticErrorDetails } from '@/app/diagnostics'
import {
  recordChatCompleted,
  recordChatFailed,
  recordChatStopped,
  type AIDiagnosticContext
} from '@/app/diagnostics/events/ai'
import type { EditorStore } from '@/app/editor/active-store'
import type { AgentAccess } from '@/app/settings/preferences/choices'
import { countUsage } from '@/app/usage'

import { agentOffers, refuseAgentChoice, rememberOffer } from './agent-offers'
import { endedUnfinished, settleReply } from './ended'
import { classifyAIChatError, type AIChatFailure } from './failure'
import { agentAccess } from './preferences'
import { credentialsReady, isACPProvider, isConfigured, isHarnessProvider } from './storage'
import { CONNECTED_AGENT_PROMPT } from './system-prompt'
import { createToolLoopTransport, directModelOptions } from './tool-loop'
import { createRunRecorder } from './trace/recorder'
import { createTraceStore } from './trace/store'

type Transport = ChatTransport<UIMessage>
type ReportError = (error: unknown) => void

/** What the document on screen holds: its page and the selection, as the agent would read it. */
const openDocument = ({ graph, state }: EditorStore) =>
  documentSummary(graph, state.currentPageId, [...state.selectedIds])

/** A coding agent on this computer, reached over the Agent Client Protocol. */
export async function createACPTransport(
  providerID: AIProviderID,
  onError?: ReportError,
  /** The document the agent works on: the HTML it writes in its reply is drawn there. */
  store?: EditorStore,
  conversation: string | null = null,
  /** The model and effort chosen for the agent; without it, the agent keeps its own. */
  choice?: (agent: ACPAgentID) => AgentChoice
) {
  const agentDef = ACP_AGENTS.find(({ id }) => `acp:${id}` === providerID)
  if (!agentDef) throw new Error(`Unknown ACP agent: ${providerID}`)
  const [{ ACPChatTransport }, { homeDir }] = await Promise.all([
    import('@/app/ai/acp/transport'),
    import('@tauri-apps/api/path')
  ])
  const { id, name } = agentDef
  // An agent that does not say which model it runs is counted under its own name.
  const used = () => ({
    provider: providerID,
    model: agentModelName(agentOffers.value[id]) ?? name,
    conversation
  })
  return new ACPChatTransport({
    agentDef,
    cwd: await homeDir(),
    onError,
    onUsage: (counts) => countUsage({ ...used(), ...counts }),
    replyHTML: store && createRunPreview(store).html,
    documentState: store && (() => JSON.stringify(openDocument(store))),
    ...(choice && { choice: () => choice(id) }),
    onOffer: (offer) => rememberOffer(id, offer),
    onRefused: (setting) => refuseAgentChoice(id, setting)
  })
}

/** The model Pi runs, and what it signs in with: a saved AI Gateway key, or its CLI's own sign-in. */
async function piAccess({
  connection,
  profile
}: ResolvedAIModelRole): Promise<{ model: string; environment: Record<string, string> }> {
  const chosenModel = profile.customModelID || profile.modelID
  const apiKey = await resolveModelConnectionAPIKey(connection.id)
  if (apiKey) return { model: chosenModel, environment: { KALKA_HARNESS_API_KEY: apiKey } }
  const { readPiAccount } = await import('@/app/ai/harness/pi-settings')
  const account = await readPiAccount()
  if (!account?.signedIn) throw new AgentSetupError('pi-sign-in')
  return {
    model: chosenModel || account.defaultModel || '',
    environment: { KALKA_HARNESS_AGENT_DIR: account.agentDir }
  }
}

/** Pi works on files kept in memory, never the person's own, so it asks only before commands. */
const PI_PERMISSIONS: Record<AgentAccess, string> = {
  read: 'allow-reads',
  ask: 'allow-edits',
  auto: 'allow-edits',
  full: 'allow-all'
}

async function createPiTransport(sessionId: string) {
  const runtime = await createAIModelRuntime('design')
  if (runtime?.kind !== 'harness') throw new Error('The Design agent is not configured for Pi')
  await assertAgentReady('pi')
  const { model, environment } = await piAccess(runtime.role)
  if (!model) throw new AgentSetupError('pi-model')
  const [{ HarnessChatTransport }, { buildPiMCPServers }] = await Promise.all([
    import('@/app/ai/harness/transport'),
    import('@/app/integrations/mcp')
  ])
  const { thinkingLevel } = runtime.role.profile
  const access = agentAccess.value
  const configuration = {
    adapter: 'pi' as const,
    sandbox: 'just-bash' as const,
    model,
    settings: {
      ...(thinkingLevel !== 'default' && { thinkingLevel }),
      permissionMode: PI_PERMISSIONS[access]
    },
    instructions: CONNECTED_AGENT_PROMPT,
    mcpServers: await buildPiMCPServers({ readOnly: access === 'read' })
  }
  return new HarnessChatTransport({ sessionId, configuration, environment })
}

interface ChatSessionOptions {
  /** The document the chat is about. */
  getActiveEditorStore: () => EditorStore
  /** The model and effort the open conversation gives a coding agent. */
  agentChoice?: (agent: ACPAgentID) => AgentChoice
  /** Where the latest reply's failure shows; the caller may own it before this module loads. */
  failure?: Ref<AIChatFailure | null>
}

export type ChatSessionManager = ReturnType<typeof createChatSessionManager>

/** Keeps the open conversation connected to the agent Settings names, one document at a time. */
export function createChatSessionManager({
  getActiveEditorStore,
  agentChoice,
  failure = ref<AIChatFailure | null>(null)
}: ChatSessionOptions) {
  let open: { chat: Chat<UIMessage>; store: EditorStore } | null = null
  /** The model or agent changed, so the open chat needs another transport. */
  let outdated = false
  /** What each document's conversation held when another document took over. */
  const keptMessages = new WeakMap<EditorStore, UIMessage[]>()
  let stopAgent: (() => Promise<void>) | null = null
  let tellAgent: (() => void) | null = null
  let wakeAgent: (() => void) | null = null
  let overrideTransport: (() => Transport) | null = null
  /** The provider's own error; the chat itself only reports that a reply failed. */
  let providerError: unknown = null
  const recorder = createRunRecorder(createTraceStore())

  const onError: ReportError = (error) => {
    providerError ??= error
  }

  /** Stops the agent process of the last conversation, if it had one. */
  async function releaseAgent(): Promise<void> {
    const stop = stopAgent
    stopAgent = null
    tellAgent = null
    wakeAgent = null
    await stop?.()
  }

  /** The transport for the agent in use, and its kind when its calls come from outside the app. */
  async function connect(store: EditorStore, sessionId: string, context: AIDiagnosticContext) {
    if (isACPProvider.value) {
      await releaseAgent()
      await assertAgentReady('acp')
      const transport = await createACPTransport(
        designProviderID.value,
        onError,
        store,
        sessionId,
        agentChoice
      )
      stopAgent = () => transport.destroy()
      tellAgent = () => transport.choiceChanged()
      wakeAgent = () => transport.wake()
      // The agent starts now, before the first message needs it.
      transport.warm()
      return { transport, agentKind: 'acp' as const }
    }
    if (isHarnessProvider.value) {
      await releaseAgent()
      const transport = await createPiTransport(sessionId)
      stopAgent = () => transport.stop()
      return { transport, agentKind: 'harness' as const }
    }
    if (overrideTransport) return { transport: overrideTransport(), agentKind: null }
    await releaseAgent()
    const runtime = await createAIModelRuntime('design')
    if (runtime?.kind !== 'direct') {
      throw new Error('The Design model is not configured for direct API access')
    }
    const transport: Transport = createToolLoopTransport({
      store,
      ...directModelOptions(runtime),
      onError,
      diagnosticContext: context,
      recorder
    })
    return { transport, agentKind: null }
  }

  async function createChat(
    store: EditorStore,
    messages: UIMessage[] | undefined,
    sessionId: string
  ): Promise<Chat<UIMessage>> {
    const context: AIDiagnosticContext = { sessionId, runId: crypto.randomUUID() }
    const { transport, agentKind } = await connect(store, sessionId, context)
    const chat: Chat<UIMessage> = new Chat<UIMessage>({
      messages,
      transport: {
        sendMessages(request) {
          context.runId = crypto.randomUUID()
          return transport.sendMessages(request)
        },
        reconnectToStream: (request) => transport.reconnectToStream(request)
      },
      onError(error) {
        const cause = providerError ?? error
        providerError = null
        failure.value = classifyAIChatError(cause)
        const { errorName, errorCode, message, stack } = diagnosticErrorDetails(cause)
        recordChatFailed({ errorName, errorCode, message, stack }, context)
      },
      onFinish(end) {
        if (end.isAbort) recordChatStopped(context)
        else if (!endedUnfinished(end)) {
          recordChatCompleted({ finishReason: end.finishReason ?? null }, context)
        }
        void settleReply(chat, store, end, { name: builtInAgentName(store) })
        // An outside agent's calls show it at work (`src/app/automation/agents.ts`); the reply is
        // over, however it ended, so it rests instead of waiting it out.
        if (agentKind) restAgents(agentKind)
      }
    })
    return chat
  }

  // Another model or effort needs no other session: the agent changes the one it has.
  const chosenNow = () => {
    const agent = ACP_AGENTS.find(({ id }) => `acp:${id}` === designProviderID.value)
    return agent && agentChoice?.(agent.id)
  }
  watch(chosenNow, () => tellAgent?.())

  function markTransportDirty(): void {
    outdated = true
  }

  return {
    failure,
    markTransportDirty,

    /** Starts the agent of the open chat again when it was stopped at rest. */
    wakeAgent: () => wakeAgent?.(),

    /** The open document's chat, connected again when the document or the agent changed. */
    async ensureChat(messages?: UIMessage[], sessionId?: string) {
      await credentialsReady
      if (!isConfigured.value) return null
      const store = getActiveEditorStore()
      if (open) keptMessages.set(open.store, open.chat.messages)
      if (open?.store === store && !outdated) return open.chat
      const chat = await createChat(
        store,
        messages ?? keptMessages.get(store),
        sessionId ?? crypto.randomUUID()
      )
      open = { chat, store }
      outdated = false
      return chat
    },

    async resetChat(): Promise<void> {
      if (open) keptMessages.delete(open.store)
      await releaseAgent()
      failure.value = null
      open = null
      outdated = false
    },

    clearFailure(): void {
      providerError = null
      failure.value = null
    },

    setOverrideTransport(factory: (() => Transport) | null): void {
      overrideTransport = factory
      markTransportDirty()
    }
  }
}
