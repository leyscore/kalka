<script setup lang="ts">
import { PopoverContent, PopoverPortal, PopoverRoot, PopoverTrigger } from 'reka-ui'
import { computed, ref } from 'vue'

import { useAIMessages } from '@kalka/vue'

import { slotClasses } from '@/components/ui/styles'
import { chatHeaderField, conversationPickerTheme } from '@/theme/chat/history'

export interface ConversationRow {
  id: string
  title: string
  documentName: string
  /** It belongs to the open document. */
  available: boolean
}

/** The conversation's name, opening the list of the others with a search. */
const {
  current,
  disabled = false,
  rows,
  selectedId
} = defineProps<{
  rows: ConversationRow[]
  selectedId?: string
  /** The name of the conversation on screen; empty for a new one. */
  current: string
  disabled?: boolean
}>()
const emit = defineEmits<{ select: [id: string] }>()

const t = useAIMessages()
const classes = slotClasses(conversationPickerTheme())
const open = ref(false)
const search = ref('')
/** Lists the conversations of every document, each with the name of its own. */
const everywhere = ref(false)
const scopes = computed(() => [
  { everywhere: false, label: t.value.thisDocument },
  { everywhere: true, label: t.value.allDocuments }
])
const found = computed(() => {
  const wanted = search.value.trim().toLocaleLowerCase()
  return rows.filter((row) => {
    if (!everywhere.value && !row.available) return false
    return `${row.title} ${row.documentName}`.toLocaleLowerCase().includes(wanted)
  })
})

function pick(id: string) {
  open.value = false
  emit('select', id)
}
</script>

<template>
  <PopoverRoot v-model:open="open">
    <PopoverTrigger :class="classes.trigger" :aria-label="t.chatHistory" :disabled="disabled">
      <span :class="classes.current">{{ current || t.newChat }}</span>
      <icon-hugeicons-chevron-down :class="classes.icon" />
    </PopoverTrigger>
    <PopoverPortal>
      <PopoverContent
        :aria-label="t.chatHistory"
        :class="classes.popover"
        :side-offset="6"
        align="start"
      >
        <input
          v-model="search"
          :class="chatHeaderField"
          :aria-label="t.searchChats"
          :placeholder="t.searchChats"
        />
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
        <div :class="classes.results">
          <button
            v-for="row in found"
            :key="row.id"
            type="button"
            :class="classes.result"
            :aria-current="row.id === selectedId ? 'true' : undefined"
            :disabled="disabled"
            @click="pick(row.id)"
          >
            <span :class="classes.resultText">
              <span :class="classes.resultTitle">{{ row.title || t.newChat }}</span>
              <span v-if="everywhere" :class="classes.resultDocument">{{ row.documentName }}</span>
            </span>
            <icon-hugeicons-check v-if="row.id === selectedId" :class="classes.icon" />
          </button>
          <p v-if="found.length === 0" :class="classes.nothing">{{ t.noChatsFound }}</p>
        </div>
      </PopoverContent>
    </PopoverPortal>
  </PopoverRoot>
</template>
