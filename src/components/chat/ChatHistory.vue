<script setup lang="ts">
import { computed, ref, watch } from 'vue'

import { useAIMessages } from '@kalka/vue'

import ChatSky from '@/components/chat/header/ChatSky.vue'
import ConversationMenu from '@/components/chat/header/ConversationMenu.vue'
import ConversationPicker from '@/components/chat/header/ConversationPicker.vue'
import ConversationTitleForm from '@/components/chat/header/ConversationTitleForm.vue'
import type { ConversationRow } from '@/components/chat/header/search'
import IconButton from '@/components/ui/button/IconButton.vue'
import { AppConfirmationDialog } from '@/components/ui/dialog'
import { slotClasses } from '@/components/ui/styles'
import { chatHeaderTheme } from '@/theme/chat/history'

/**
 * The top of the chat: the conversation on screen and the way to the others, over the agent's sky
 * when the default slot draws one.
 */
const {
  disabled = false,
  saved = false,
  plain = false,
  conversations,
  selectedId
} = defineProps<{
  conversations: ConversationRow[]
  selectedId?: string
  /** A change of conversation is under way. */
  disabled?: boolean
  /** The conversation on screen is kept, so it can be renamed, exported or deleted. */
  saved?: boolean
  /** Over the canvas: no sky, and the other conversations open in a menu instead of a list. */
  plain?: boolean
}>()
const emit = defineEmits<{
  select: [id: string]
  create: []
  /** The list of conversations, which covers this one. */
  list: []
  rename: [id: string, title: string]
  saveTrace: [id: string]
  delete: [id: string]
}>()

const t = useAIMessages()
const classes = slotClasses(chatHeaderTheme())
const title = computed(() => conversations.find((row) => row.id === selectedId)?.title ?? '')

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
  <div :class="classes.root" :data-sky="!plain || undefined">
    <ChatSky v-if="$slots.default && !plain" />
    <div :class="classes.bar">
      <button
        v-if="!plain"
        type="button"
        :class="classes.list"
        :aria-label="t.chatHistory"
        :disabled="disabled"
        data-slot="open-conversations"
        @click="emit('list')"
      >
        <icon-hugeicons-chevron-left :class="classes.icon" />
        <span :class="classes.title">{{ title || t.newChat }}</span>
      </button>
      <ConversationPicker
        v-else
        :rows="conversations"
        :selected-id="selectedId"
        :current="title"
        :disabled="disabled"
        @select="emit('select', $event)"
      />
      <slot name="actions" />
      <IconButton size="sm" :label="t.newChat" :disabled="disabled" @click="emit('create')">
        <icon-hugeicons-plus :class="classes.icon" />
      </IconButton>
      <ConversationMenu
        v-if="saved"
        :disabled="disabled"
        :keep-focus="task === 'rename'"
        @rename="startRename"
        @save-trace="selectedId && emit('saveTrace', selectedId)"
        @delete="task = 'delete'"
      />
    </div>
    <slot />
    <ConversationTitleForm
      v-if="task === 'rename'"
      :key="renames"
      :current="title"
      :disabled="disabled"
      @save="rename"
      @cancel="task = null"
    />
    <AppConfirmationDialog
      v-model:open="deleting"
      tone="danger"
      :heading="t.deleteChatConfirmation"
      :description="t.deleteChatDescription({ title })"
      :confirm-label="t.deleteChat"
      :cancel-label="t.cancelChatAction"
      :confirm-disabled="disabled"
      @confirm="confirmDeletion"
    />
  </div>
</template>
