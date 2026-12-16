<script setup lang="ts">
import { useTextareaAutosize, watchDebounced } from '@vueuse/core'
import { ref, useTemplateRef, watch } from 'vue'

/**
 * Text written into the project's memory: a borderless area that grows with what is written and
 * saves as you type, after a short pause, and when it loses focus. Escape puts back what was
 * there; Enter saves and leaves when `single` is set, as a one-line rule does.
 */
const {
  value,
  placeholder = '',
  label,
  single = false,
  autofocus = false
} = defineProps<{
  value: string
  placeholder?: string
  /** Accessible name when no visible label names the field. */
  label?: string
  single?: boolean
  autofocus?: boolean
}>()

const emit = defineEmits<{ commit: [value: string]; done: [] }>()

const draft = ref(value)
const textarea = useTemplateRef<HTMLTextAreaElement>('textarea')
const { triggerResize } = useTextareaAutosize({ element: textarea, input: draft })

// A change from elsewhere (an agent, a peer, an Undo) shows unless the person is writing here.
watch(
  () => value,
  (next) => {
    if (document.activeElement !== textarea.value) draft.value = next
  }
)
watchDebounced(draft, (next) => emit('commit', next), { debounce: 500 })

function onKeydown(event: KeyboardEvent): void {
  if (event.code === 'Escape') {
    draft.value = value
    textarea.value?.blur()
    return
  }
  if (single && event.code === 'Enter' && !event.shiftKey) {
    event.preventDefault()
    textarea.value?.blur()
  }
}

function onBlur(): void {
  emit('commit', draft.value)
  emit('done')
}

defineExpose({
  focus: () => {
    textarea.value?.focus()
    triggerResize()
  }
})
</script>

<template>
  <textarea
    ref="textarea"
    v-model="draft"
    rows="1"
    :placeholder="placeholder"
    :aria-label="label"
    :autofocus="autofocus"
    data-slot="project-text"
    @keydown="onKeydown"
    @blur="onBlur"
  />
</template>
