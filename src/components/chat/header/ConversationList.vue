<script setup lang="ts">
import { computed, onMounted, useTemplateRef } from 'vue'

import { useAIMessages, useI18n } from '@kalka/vue'

import type { AutomaticAgent } from '@/app/automatic-agents/settings'
import { whenChanged } from '@/app/home/when'
import AutomaticAgentList from '@/components/agents/AutomaticAgentList.vue'
import AgentCreature from '@/components/chat/AgentCreature.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import { slotClasses } from '@/components/ui/styles'
import { conversationListTheme } from '@/theme/chat/conversations'
import { chatHeaderField } from '@/theme/chat/history'
import type { AgentBannerState } from '@/theme/chat/sky'

import { useConversationSearch, type ConversationRow } from './search'

/**
 * The chat's conversations, each with a face of its own and where it is at, over the one that is
 * open; the person's automatic agents wait under them.
 */
const {
  disabled = false,
  rows,
  selectedId,
  state
} = defineProps<{
  rows: ConversationRow[]
  /** The conversation on screen under the list. */
  selectedId?: string
  /** What the agent of the conversation on screen is up to. */
  state?: AgentBannerState
  disabled?: boolean
}>()
const emit = defineEmits<{
  select: [id: string]
  create: []
  close: []
  runAgent: [agent: AutomaticAgent]
}>()

const t = useAIMessages()
const { locale } = useI18n()
const classes = slotClasses(conversationListTheme())
const { everywhere, found, scopes, search } = useConversationSearch(() => rows)

/** What the selected conversation says in place of its date while its agent is busy. */
const live = computed(() => {
  if (state === 'working') return t.value.agentWorking
  return state === 'waiting' ? t.value.agentWaiting : null
})
function stateOf(row: ConversationRow): string {
  if (row.id === selectedId && live.value) return live.value
  const time = Date.parse(row.updatedAt)
  return Number.isNaN(time) ? '' : whenChanged(time, locale.value)
}

const field = useTemplateRef<HTMLInputElement>('field')
onMounted(() => field.value?.focus({ preventScroll: true }))
</script>

<template>
  <section
    :class="classes.root"
    :aria-label="t.conversations"
    data-slot="conversation-list"
    @keydown.esc.stop="emit('close')"
  >
    <header :class="classes.head">
      <h2 :class="classes.heading">{{ t.conversations }}</h2>
      <IconButton size="sm" :label="t.newChat" :disabled="disabled" @click="emit('create')">
        <icon-hugeicons-plus :class="classes.icon" />
      </IconButton>
      <IconButton size="sm" :label="t.backToConversation" @click="emit('close')">
        <icon-hugeicons-cancel-01 :class="classes.icon" />
      </IconButton>
    </header>
    <div :class="classes.search">
      <input
        ref="field"
        v-model="search"
        :class="chatHeaderField"
        :aria-label="t.searchChats"
        :placeholder="t.searchChats"
      />
    </div>
    <div role="group" :class="classes.scopes" :aria-label="t.chatScope">
      <button
        v-for="scope in scopes"
        :key="scope.label"
        type="button"
        :class="classes.scope"
        :aria-pressed="everywhere === scope.everywhere"
        @click="everywhere = scope.everywhere"
      >
        {{ scope.label }}
      </button>
    </div>
    <div :class="classes.rows">
      <button
        v-for="row in found"
        :key="row.id"
        type="button"
        :class="classes.row"
        :aria-label="row.title || t.newChat"
        :aria-current="row.id === selectedId ? 'true' : undefined"
        :disabled="disabled"
        @click="emit('select', row.id)"
      >
        <AgentCreature
          :seed="row.id"
          :class="classes.creature"
          :data-working="(row.id === selectedId && state === 'working') || undefined"
          own-color
        />
        <span :class="classes.text">
          <span :class="classes.title">{{ row.title || t.newChat }}</span>
          <span v-if="everywhere" :class="classes.detail">{{ row.documentName }}</span>
        </span>
        <span
          :class="classes.state"
          :data-live="(row.id === selectedId && live !== null) || undefined"
          >{{ stateOf(row) }}</span
        >
      </button>
      <p v-if="found.length === 0" :class="classes.nothing">{{ t.noChatsFound }}</p>
    </div>
    <AutomaticAgentList @run="emit('runAgent', $event)" />
  </section>
</template>
