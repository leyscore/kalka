<script setup lang="ts">
import { computed, ref, watch } from 'vue'

import { useAIMessages } from '@kalka/vue'

import AgentCreature from '@/components/chat/AgentCreature.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import { AppConfirmationDialog } from '@/components/ui/dialog'
import { slotClasses } from '@/components/ui/styles'
import { chatHeaderTheme } from '@/theme/chat/header'
import type { AgentBannerState } from '@/theme/chat/sky'

import ConversationMenu from './ConversationMenu.vue'
import ConversationTitleForm from './ConversationTitleForm.vue'
import OtherAgents, { type OtherAgent } from './OtherAgents.vue'

/** The agent on screen, and what it is up to. */
export interface HeaderAgent {
  name: string
  /** Its color, as a CSS color. */
  color: string
  state: AgentBannerState
  /** One short line, such as "Composing the hero" or "Waiting for you". */
  status: string
  /** Other agents at work in the document. */
  others: OtherAgent[]
}

/**
 * The top of the chat, in one line: the agent, the conversation's title, which opens the others,
 * and what the agent is doing. The menu holds what is done to the conversation now and then.
 */
const {
  agent = null,
  closable = false,
  disabled = false,
  named = false,
  saved = false,
  heading,
  selectedId
} = defineProps<{
  agent?: HeaderAgent | null
  /** The title of the conversation on screen; empty for a new one. */
  heading: string
  selectedId?: string
  /** An agent the person added: its one conversation carries its name and lasts as long as it does. */
  named?: boolean
  /** A change of conversation is under way. */
  disabled?: boolean
  /** The conversation on screen is kept, so it can be renamed, exported or deleted. */
  saved?: boolean
  /** Over the canvas, where the conversation closes. */
  closable?: boolean
}>()
const emit = defineEmits<{
  create: []
  /** The list of conversations, which covers this one. */
  list: []
  rename: [id: string, title: string]
  saveTrace: [id: string]
  delete: [id: string]
  /** Goes to another agent at work. */
  show: [agentId: string]
  /** The named agent leaves the document. */
  leave: []
  close: []
}>()
defineSlots<{
  /** What the chat adds before the menu. */
  actions?(): unknown
}>()

const t = useAIMessages()
const classes = slotClasses(chatHeaderTheme())

/** What is being done to the conversation on screen; choosing another one drops it. */
const task = ref<'rename' | 'delete' | null>(null)
/** Counts the times Rename was chosen: each starts over from the current title. */
const renames = ref(0)
watch(
  () => selectedId,
  () => (task.value = null)
)
const deleting = computed({
  get: () => task.value === 'delete',
  set: (open) => {
    if (open) task.value = 'delete'
    else if (task.value === 'delete') task.value = null
  }
})

function startRename() {
  renames.value += 1
  task.value = 'rename'
}
function rename(name: string) {
  if (selectedId) emit('rename', selectedId, name)
  task.value = null
}
function confirmDeletion() {
  if (selectedId) emit('delete', selectedId)
  task.value = null
}
</script>

<template>
  <header :class="classes.root" data-slot="chat-header" :data-state="agent?.state">
    <div :class="classes.bar">
      <span v-if="agent" role="img" :aria-label="agent.name" :class="classes.tile">
        <AgentCreature
          :seed="agent.name"
          :class="classes.creature"
          :data-state="agent.state"
          :style="{ color: agent.color }"
        />
      </span>
      <div :class="classes.words">
        <span v-if="named" :class="classes.title">{{ agent?.name }}</span>
        <button
          v-else
          type="button"
          :class="classes.open"
          :aria-label="t.chatHistory"
          :disabled="disabled"
          data-slot="open-conversations"
          @click="emit('list')"
        >
          <span :class="classes.title">{{ heading || agent?.name || t.newChat }}</span>
          <icon-hugeicons-chevron-down :class="classes.openIcon" aria-hidden="true" />
        </button>
        <span v-if="agent" :class="classes.status" role="status">
          <span aria-hidden="true" :class="classes.dot" :data-state="agent.state" />
          <span :class="classes.statusText">{{ agent.status }}</span>
        </span>
      </div>
      <OtherAgents
        v-if="agent?.others.length"
        :agents="agent.others"
        @show="emit('show', $event)"
      />
      <slot name="actions" />
      <ConversationMenu
        :disabled="disabled"
        :keep-focus="task === 'rename'"
        :named="named ? agent?.name : undefined"
        :saved="saved && !named"
        @rename="startRename"
        @save-trace="selectedId && emit('saveTrace', selectedId)"
        @delete="task = 'delete'"
        @leave="emit('leave')"
      />
      <IconButton
        v-if="!named"
        size="sm"
        :label="t.newChat"
        :disabled="disabled"
        @click="emit('create')"
      >
        <icon-hugeicons-plus :class="classes.icon" />
      </IconButton>
      <IconButton
        v-if="closable"
        size="sm"
        :label="t.closeConversation"
        data-test-id="chat-card-close"
        @click="emit('close')"
      >
        <icon-hugeicons-cancel-01 :class="classes.icon" />
      </IconButton>
    </div>
    <ConversationTitleForm
      v-if="task === 'rename'"
      :key="renames"
      :current="heading"
      :disabled="disabled"
      @save="rename"
      @cancel="task = null"
    />
    <AppConfirmationDialog
      v-model:open="deleting"
      tone="danger"
      :heading="t.deleteChatConfirmation"
      :description="t.deleteChatDescription({ title: heading })"
      :confirm-label="t.deleteChat"
      :cancel-label="t.cancelChatAction"
      :confirm-disabled="disabled"
      @confirm="confirmDeletion"
    />
  </header>
</template>
