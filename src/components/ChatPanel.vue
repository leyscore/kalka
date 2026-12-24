<script setup lang="ts">
import type { Chat } from '@ai-sdk/vue'
import type { UIMessage } from 'ai'
import { computed, nextTick, ref, shallowRef, useTemplateRef } from 'vue'

import { useAIMessages, useReviewMessages } from '@kalka/vue'

import { useDesktopRunStatus } from '@/app/ai/chat/progress/desktop'
import { useRunTimeLimit } from '@/app/ai/chat/progress/enforce'
import { useRunProgress } from '@/app/ai/chat/progress/live'
import { runStatsOf } from '@/app/ai/chat/progress/stats'
import { runTimeLimit } from '@/app/ai/chat/progress/time-limit'
import { useChatRunLocation } from '@/app/ai/chat/run-location'
import type { ChatSubmission } from '@/app/ai/chat/submission/types'
import { useChatSubmission } from '@/app/ai/chat/submission/use'
import { leadingMention } from '@/app/ai/chat/team'
import { saveChatTrace } from '@/app/ai/chat/trace/export'
import { useAIChat } from '@/app/ai/chat/use'
import { openAISetup } from '@/app/ai/models/settings/onboarding/dialog'
import { didHitStepLimit } from '@/app/ai/tools'
import { useVersionRequests } from '@/app/ai/versions/use'
import { startAutomaticAgents } from '@/app/automatic-agents/run'
import type { AutomaticAgent } from '@/app/automatic-agents/settings'
import { getActiveEditorStore } from '@/app/editor/active-store'
import { flyToNextCreation } from '@/app/presence/fly-to-work'
import { requestReview } from '@/app/review/use'
import { openSettings } from '@/app/settings/open'
import { toast } from '@/app/shell/ui'
import AddAgent from '@/components/chat/AddAgent.vue'
import AgentQuestions from '@/components/chat/AgentQuestions.vue'
import AgentTabs from '@/components/chat/AgentTabs.vue'
import ChatIdeas from '@/components/chat/ChatIdeas.vue'
import ChatInput from '@/components/chat/ChatInput.vue'
import ChatReconnectNotice from '@/components/chat/ChatReconnectNotice.vue'
import ChatRunLocation from '@/components/chat/ChatRunLocation.vue'
import ChatRunProgress from '@/components/chat/ChatRunProgress.vue'
import ChatTranscript from '@/components/chat/ChatTranscript.vue'
import ConnectAgent from '@/components/chat/connect/ConnectAgent.vue'
import ReferenceLibraries from '@/components/chat/connect/ReferenceLibraries.vue'
import ChatHeader from '@/components/chat/header/ChatHeader.vue'
import ConversationList from '@/components/chat/header/ConversationList.vue'
import { releaseImages } from '@/components/chat/input/useImageDrafts'
import { useImageDrop } from '@/components/chat/input/useImageDrop'
import { submissionNotice } from '@/components/chat/panel/submissionNotice'
import { useAgentBanner } from '@/components/chat/panel/useAgentBanner'
import { useAgentTeam } from '@/components/chat/panel/useAgentTeam'
import { useFailureNotice } from '@/components/chat/panel/useFailureNotice'
import { useLibrariesOffer } from '@/components/chat/panel/useLibrariesOffer'
import { useMessageInbox, type MessageComposer } from '@/components/chat/panel/useMessageInbox'
import { useOpenConversation } from '@/components/chat/panel/useOpenConversation'
import PermissionCard from '@/components/chat/PermissionCard.vue'
import TeammateFailure from '@/components/chat/TeammateFailure.vue'
import ProjectKnowledgeLine from '@/components/project/ProjectKnowledgeLine.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import { slotClasses } from '@/components/ui/styles'
import { chatPanelTheme } from '@/theme/chat/panel'

/** The AI panel: the agents of the open document, their conversations, and the message field. */
const { floating: card = false } = defineProps<{
  /** In a card over the full-screen canvas, where the agents' faces stand in for the tabs. */
  floating?: boolean
}>()
const emit = defineEmits<{ close: [] }>()
const t = useAIMessages()
const reviewTexts = useReviewMessages()
const classes = slotClasses(chatPanelTheme())
const { clearChatFailure, ensureChat, history, isConfigured } = useAIChat()

/** The main chat once it runs; before that, its saved conversation is what shows. */
const chat = shallowRef<Chat<UIMessage> | null>(null)
const submission = useChatSubmission({
  chat,
  ensureChat,
  clearFailure: clearChatFailure,
  flush: history.flush,
  getEditor: getActiveEditorStore,
  report(problem) {
    const remedies = { openSettings: () => openSettings('ai'), openSetup: () => openAISetup() }
    const { text, action } = submissionNotice(problem, t.value, remedies)
    toast.error(text, action)
  }
})

const agents = useAgentTeam(chat)
const { current: teammate, tabs } = agents
const conversation = useOpenConversation({
  chat,
  cancelSubmission: submission.cancel,
  onDocumentChange: () => agents.show(null)
})
const status = computed(() => (teammate.value?.chat ?? chat.value)?.status ?? 'ready')
const messages = computed(
  () => (teammate.value?.chat ?? chat.value)?.messages ?? history.messages.value
)
const heldByAgent = computed(() => conversation.keptByAgent.value && messages.value.length > 0)
const canWrite = computed(() => isConfigured.value && !heldByAgent.value && !history.readOnly.value)

const { banner, followAgent } = useAgentBanner(teammate, status)
const failure = useFailureNotice({ chat, status, regenerate: submission.regenerate })
const { offer: reconnectOffer, reconnecting, signInExpired } = failure
const libraries = useLibrariesOffer(() => banner.value?.state === 'working')
const runLocation = useChatRunLocation()

const composer = useTemplateRef<MessageComposer>('composer')
const panel = useTemplateRef<HTMLElement>('panel')
const { dragging } = useImageDrop(panel, {
  enabled: () => composer.value !== null,
  onImages: (files) => composer.value?.dropFiles(files)
})

// Several versions of one request are written side by side, by the main chat and named agents.
const versions = useVersionRequests({
  getStore: getActiveEditorStore,
  ready: () => !submission.busy.value && !agents.mainWorking(),
  sendMain: submission.submit
})

async function send(message: ChatSubmission) {
  const forMainChat = !teammate.value && !leadingMention(message.displayText)
  if (forMainChat && versions.intercept(message)) return
  const route = await agents.route(message)
  if (route === 'refused') composer.value?.restoreDraft(message)
  if (route !== 'main') return

  const stillHere = conversation.stillHere()
  // What the agent makes for this request comes into view as it lands.
  flyToNextCreation(getActiveEditorStore())
  if (await submission.submit(message)) return
  // An unsent message goes back only to the conversation it was written in.
  if (stillHere()) composer.value?.restoreDraft(message)
  else releaseImages(message.images)
}
useMessageInbox(composer, send)

const title = computed(() => {
  const id = history.current.value?.id
  return conversation.conversations.value.find((row) => row.id === id)?.title ?? ''
})

/** The list of conversations, over the one on screen until another is chosen. */
const listing = ref(false)
async function closeList() {
  listing.value = false
  await nextTick()
  panel.value?.querySelector<HTMLElement>('[data-slot="open-conversations"]')?.focus()
}
function fromList(change: () => unknown) {
  void change()
  void closeList()
}
function runAgent(agent: AutomaticAgent) {
  listing.value = false
  startAutomaticAgents(getActiveEditorStore(), [agent])
}

function stop() {
  if (teammate.value) void teammate.value.chat.stop()
  else submission.stop()
}

/** A reply cut short by its steps or its time limit can pick up where it was. */
const canContinue = computed(() => {
  const readOnly = history.readOnly.value || heldByAgent.value
  if (teammate.value || readOnly || status.value !== 'ready') return false
  const reply = messages.value.at(-1)
  if (reply?.role !== 'assistant') return false
  return didHitStepLimit() || runStatsOf(reply).timeLimit !== undefined
})
function continueReply() {
  void submission.submit({
    displayText: t.value.continueChatPrompt,
    images: [],
    modelText: 'Continue where you left off',
    nodes: []
  })
}

async function saveTrace(id: string) {
  const open = history.current.value
  if (open?.id !== id) return
  await saveChatTrace(open, messages.value).catch(() => toast.error(t.value.chatTraceFailed))
}

/** The reply on screen as it runs, also shown by the desktop app outside its window. */
const progress = useRunProgress(messages, status, runTimeLimit)
const { available: floatable, floating, toggleFloating } = useDesktopRunStatus(progress, stop)
// The time limit holds for every agent of the document, on screen or not.
useRunTimeLimit(() => {
  const running = agents.team.value.map(({ chat: own }) => ({
    chat: own,
    stop: () => void own.stop()
  }))
  if (chat.value) running.unshift({ chat: chat.value, stop: () => void submission.stop() })
  return running
})
</script>

<template>
  <div ref="panel" data-test-id="chat-panel" :class="classes.root">
    <ConversationList
      v-if="listing"
      :rows="conversation.conversations.value"
      :selected-id="history.current.value?.id"
      :state="banner?.state"
      :disabled="history.busy.value"
      @select="fromList(() => conversation.open($event))"
      @create="fromList(conversation.create)"
      @close="closeList"
      @run-agent="runAgent"
    />
    <!-- Under the list, the conversation keeps its draft and its reply but takes no key. -->
    <div :class="classes.conversation" :inert="listing">
      <ChatHeader
        :agent="banner"
        :closable="card"
        :disabled="history.busy.value"
        :heading="title"
        :named="teammate !== undefined"
        :saved="conversation.saved.value"
        :selected-id="history.current.value?.id"
        @close="emit('close')"
        @create="conversation.create"
        @delete="conversation.remove"
        @leave="teammate && agents.close(teammate.name)"
        @list="listing = true"
        @rename="conversation.rename"
        @save-trace="saveTrace"
        @show="followAgent"
      >
        <template #actions>
          <!-- Once there are several, their list has this button, and so do the faces of the card. -->
          <AddAgent v-if="isConfigured && !tabs.length && !card">
            <IconButton size="sm" :label="t.addAgent" data-test-id="chat-add-agent">
              <icon-hugeicons-user-add-01 class="size-4" />
            </IconButton>
          </AddAgent>
        </template>
      </ChatHeader>
      <p v-if="history.storageError.value" role="alert" :class="classes.failure">
        {{ t.chatStorageFailed }}
      </p>
      <ConnectAgent v-if="!isConfigured" />
      <AgentTabs
        v-if="tabs.length && !card"
        :selected="teammate?.name ?? null"
        :tabs="tabs"
        @close="agents.close"
        @select="agents.show"
      />

      <template v-if="messages.length || isConfigured">
        <p
          v-if="status === 'ready' && history.current.value?.interrupted"
          role="status"
          :class="classes.note"
        >
          {{ t.chatInterrupted }}
        </p>
        <ChatTranscript
          :interactive="chat !== null && !teammate && !submission.busy.value"
          :messages="messages"
          :nodes-live="!history.readOnly.value"
          :reconnect="signInExpired"
          :reconnecting="reconnecting"
          :show-continue="canContinue"
          :status="status"
          @continue="continueReply"
          @edit="submission.resend"
          @reconnect="failure.reconnect"
          @regenerate="submission.regenerate"
          @restore="submission.restore"
          @revert="submission.revert"
          @review="requestReview(getActiveEditorStore(), reviewTexts)"
        >
          <template #empty>
            <ChatIdeas v-if="canWrite && !teammate"><ProjectKnowledgeLine /></ChatIdeas>
          </template>
        </ChatTranscript>
        <p v-if="heldByAgent" role="status" :class="classes.note">{{ t.chatAgentReadOnly }}</p>
        <p v-if="history.readOnly.value" role="status" :class="classes.note">
          {{ t.chatReadOnly }}
        </p>
        <ChatReconnectNotice
          v-if="reconnectOffer"
          :busy="reconnecting || submission.busy.value"
          :notice="reconnectOffer"
          @dismiss="failure.dismiss"
          @reconnect="failure.reconnect"
          @resend="failure.resend"
        />
        <TeammateFailure v-if="teammate" :key="teammate.name" :agent="teammate" />
        <AgentQuestions />
        <ChatRunLocation
          v-if="runLocation"
          :agent="runLocation.agent"
          :page="runLocation.page"
          @open="runLocation.open"
        />
        <ChatRunProgress
          v-if="progress.running"
          :floatable="floatable"
          :floating="floating"
          :progress="progress"
          @float="toggleFloating"
        />
        <PermissionCard />
        <ChatInput
          v-if="canWrite"
          ref="composer"
          :disabled="history.busy.value || submission.busy.value"
          :dragging="dragging"
          :status="status"
          :versions="!teammate"
          @error="toast.error"
          @stop="stop"
          @submit="send"
        />
      </template>
    </div>

    <!-- Floats over the window's corner, so it never pushes the chat. -->
    <Teleport to="body">
      <ReferenceLibraries
        v-if="banner && libraries.open.value"
        :agent="banner.name"
        :color="banner.color"
        :libraries="libraries.libraries.value"
        @connect="libraries.connect"
        @dismiss="libraries.dismiss"
      />
    </Teleport>
  </div>
</template>
