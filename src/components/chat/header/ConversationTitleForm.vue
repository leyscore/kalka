<script setup lang="ts">
import { nextTick, onMounted, ref, useTemplateRef } from 'vue'

import { useAIMessages } from '@kalka/vue'

import AppButton from '@/components/ui/button/AppButton.vue'
import { slotClasses } from '@/components/ui/styles'
import { chatHeaderField, chatHeaderTheme } from '@/theme/chat/history'

/** Renames the conversation in place, its current title selected to be typed over. */
const { current, disabled = false } = defineProps<{ current: string; disabled?: boolean }>()
const emit = defineEmits<{ save: [title: string]; cancel: [] }>()

const t = useAIMessages()
const classes = slotClasses(chatHeaderTheme())
const name = ref(current)
const field = useTemplateRef<HTMLInputElement>('field')

// The menu that opened this lets go of the focus once it has closed.
onMounted(async () => {
  await nextTick()
  field.value?.focus()
  field.value?.select()
})

function submit() {
  if (name.value.trim()) emit('save', name.value)
  else emit('cancel')
}
</script>

<template>
  <form :class="classes.renameForm" @submit.prevent="submit" @keydown.esc.stop="emit('cancel')">
    <input ref="field" v-model="name" :class="chatHeaderField" :aria-label="t.chatTitle" />
    <div :class="classes.renameActions">
      <AppButton size="xs" @click="emit('cancel')">{{ t.cancelChatAction }}</AppButton>
      <AppButton type="submit" size="xs" :disabled="disabled || !name.trim()">
        {{ t.saveChatTitle }}
      </AppButton>
    </div>
  </form>
</template>
