<script setup lang="ts">
import { computed } from 'vue'

import { useAIMessages } from '@kalka/vue'

import { slotClasses } from '@/components/ui/styles'
import { chatSuggest } from '@/theme/chat/suggest'

/** The skills or documents a name being typed could be, above the message field. */
const highlighted = defineModel<number>('highlighted', { required: true })
const { kind, names, sign } = defineProps<{
  kind: 'skill' | 'document'
  names: string[]
  sign: string
}>()
const emit = defineEmits<{ accept: [name: string] }>()

const t = useAIMessages()
const classes = slotClasses(chatSuggest())
const heading = computed(() =>
  kind === 'skill' ? t.value.suggestSkills : t.value.suggestDocuments
)
</script>

<template>
  <ul
    id="chat-suggestions"
    data-test-id="chat-suggestions"
    role="listbox"
    :class="classes.root"
    :aria-label="heading"
  >
    <li role="presentation" :class="classes.heading">{{ heading }}</li>
    <!-- Pressing keeps the caret in the field, which takes the name. -->
    <li
      v-for="(name, row) in names"
      :id="`chat-suggestion-${row}`"
      :key="name"
      role="option"
      :class="classes.option"
      :aria-selected="row === highlighted"
      :data-active="row === highlighted ? true : undefined"
      @mousemove="highlighted = row"
      @mousedown.prevent="emit('accept', name)"
    >
      <span aria-hidden="true" :class="classes.sign">{{ sign }}</span>
      <span :class="classes.name">{{ name }}</span>
    </li>
  </ul>
</template>
