import { ref, watch } from 'vue'

import { IS_BROWSER } from '@kalka/core/constants'

import { createAgentChoices, latestAgentChoices } from '@/app/ai/chat/agent-choices'
import type { AIChatFailure } from '@/app/ai/chat/failure'
import { createConversationHistory } from '@/app/ai/chat/history/controller'
import type { Answerer } from '@/app/ai/chat/history/types'
import { agentAccess, webAccess } from '@/app/ai/chat/preferences'
import {
  isACPProvider,
  isConfigured,
  isHarnessProvider,
  registerAIChatEffects
} from '@/app/ai/chat/storage'
import type { ChatSessionManager } from '@/app/ai/chat/transports'
import { designModelProfile, designProviderID } from '@/app/ai/models'
import { exposeChatTransportOverride } from '@/app/browser-bridge'
import { getActiveEditorStore } from '@/app/editor/active-store'

export type PropertiesTab = 'design' | 'code' | 'ai' | 'lint'

type TransportOverride = Parameters<ChatSessionManager['setOverrideTransport']>[0]

const activeTab = ref<PropertiesTab>('design')
const chatFailure = ref<AIChatFailure | null>(null)

let transportOverride: TransportOverride = null
let session: Promise<ChatSessionManager> | null = null

async function createSession(): Promise<ChatSessionManager> {
  const { createChatSessionManager } = await import('@/app/ai/chat/transports')
  const created = createChatSessionManager({
    getActiveEditorStore,
    agentChoice: agentChoices.choiceOf,
    failure: chatFailure
  })
  if (transportOverride) created.setOverrideTransport(transportOverride)
  return created
}

/**
 * The session's model SDKs, tools and agent transports load with the first chat, not with the
 * app: the home screen and an empty document never need them.
 */
function loadSession(): Promise<ChatSessionManager> {
  session ??= createSession()
  return session
}

/** Tells the session about a change. Before the first chat there is none to tell. */
function tellSession(change: (session: ChatSessionManager) => void): void {
  void session?.then(change)
}

function markTransportDirty(): void {
  tellSession((loaded) => loaded.markTransportDirty())
}

function clearChatFailure(): void {
  chatFailure.value = null
  tellSession((loaded) => loaded.clearFailure())
}

function backend(): Answerer['backend'] {
  if (isHarnessProvider.value) return 'harness'
  return isACPProvider.value ? 'acp' : 'direct'
}

const history = createConversationHistory({
  getEditor: getActiveEditorStore,
  ensureChat: async (...conversation) => (await loadSession()).ensureChat(...conversation),
  resetChat: async () => (await session)?.resetChat(),
  answerer: () => ({
    backend: backend(),
    profileId: designModelProfile.value?.id ?? null,
    agentChoices: { ...latestAgentChoices.value }
  })
})
const agentChoices = createAgentChoices(history)

registerAIChatEffects(markTransportDirty)

// A coding agent learns its rights as its session starts, so the next message starts another.
watch([agentAccess, webAccess], () => {
  if (isACPProvider.value || isHarnessProvider.value) markTransportDirty()
})

if (IS_BROWSER) {
  exposeChatTransportOverride((factory) => {
    transportOverride = factory
    tellSession((loaded) => loaded.setOverrideTransport(factory))
  })
}

/**
 * Starts a connected agent (Claude Code, Codex, Gemini) as the chat opens, so the first message
 * does not wait the half minute it takes to start and connect Kalka's tools. A failure stays
 * silent here; the first message tries again and reports it.
 */
function warmAgent(): void {
  if (!isACPProvider.value || !isConfigured.value) return
  history.ensureChat().catch(() => undefined)
}

/**
 * Starts the open chat's agent again if it was stopped at rest, as the person starts to write, so
 * their message does not wait for it.
 */
function wakeAgent(): void {
  tellSession((loaded) => loaded.wakeAgent())
}

export function useAIChat() {
  return {
    /** The panel the right side shows; the agent's conversation is one of them. */
    activeTab,
    providerID: designProviderID,
    isConfigured,
    history,
    /** The model and effort of each coding agent, in this conversation. */
    agentChoices,
    ensureChat: history.ensureChat,
    chatFailure,
    clearChatFailure,
    /** The next message rebuilds the transport, restarting an agent with its new sign-in. */
    markTransportDirty,
    warmAgent,
    wakeAgent
  }
}
