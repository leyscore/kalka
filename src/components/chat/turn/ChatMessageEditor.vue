<script setup lang="ts">
import { useTextareaAutosize } from '@vueuse/core'
import { computed, onMounted, ref, useTemplateRef } from 'vue'

import { useAIMessages } from '@kalka/vue'

import AppButton from '@/components/ui/button/AppButton.vue'
import { slotClasses } from '@/components/ui/styles'
import { chatRequestTheme } from '@/theme/chat/turn'

/** Rewords the last request where it stands: Enter sends it again, Escape keeps the old words. */
const { text } = defineProps<{ text: string }>()
const emit = defineEmits<{ save: [text: string]; cancel: [] }>()

const t = useAIMessages()
const classes = slotClasses(chatRequestTheme())
const words = ref(text)
const blank = computed(() => words.value.trim() === '')
const field = useTemplateRef<HTMLTextAreaElement>('field')
useTextareaAutosize({ element: field, input: words, maxHeight: 200 })

onMounted(() => {
  const end = words.value.length
  field.value?.focus()
  field.value?.setSelectionRange(end, end)
})

function send() {
  if (!blank.value) emit('save', words.value)
}

function onKeydown(event: KeyboardEvent) {
  const sends = event.code === 'Enter' && !event.shiftKey && !event.isComposing
  if (!sends && event.code !== 'Escape') return
  event.preventDefault()
  if (sends) send()
  else emit('cancel')
}
</script>

<template>
  <div data-slot="chat-message-editor" :class="classes.editor">
    <textarea
      ref="field"
      v-model="words"
      :class="classes.editorField"
      :aria-label="t.editMessage"
      rows="2"
      @keydown="onKeydown"
      @copy.stop
      @cut.stop
      @paste.stop
    />
    <div :class="classes.editorActions">
      <AppButton variant="ghost" size="xs" @click="emit('cancel')">{{ t.cancelEdit }}</AppButton>
      <AppButton
        data-test-id="chat-resend"
        color="primary"
        size="xs"
        :disabled="blank"
        @click="send"
      >
        {{ t.resendMessage }}
      </AppButton>
    </div>
  </div>
</template>
