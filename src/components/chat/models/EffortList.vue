<script setup lang="ts">
import { ListboxContent, ListboxItem, ListboxRoot, type AcceptableValue } from 'reka-ui'

import { useAIMessages } from '@kalka/vue'

import { slotClasses } from '@/components/ui/styles'
import { chatModelMenuTheme } from '@/theme/chat/profile'

/** How hard the chosen model thinks, beside the models. */
const { efforts } = defineProps<{ efforts: { value: string; label: string }[] }>()
const effort = defineModel<string>()
const t = useAIMessages()
const classes = slotClasses(chatModelMenuTheme())

function pick(value: AcceptableValue) {
  if (typeof value === 'string') effort.value = value
}
</script>

<template>
  <ListboxRoot
    highlight-on-hover
    data-test-id="chat-effort-list"
    :model-value="effort"
    :class="classes.efforts"
    @update:model-value="pick"
  >
    <p :class="classes.heading">{{ t.thinkingLevel }}</p>
    <ListboxContent :aria-label="t.thinkingLevel" :class="classes.effortList">
      <ListboxItem
        v-for="{ label, value } in efforts"
        :key="value"
        :value="value"
        :class="classes.effort"
      >
        <span :class="classes.name">{{ label }}</span>
        <icon-hugeicons-check
          :class="classes.check"
          :data-chosen="value === effort"
          aria-hidden="true"
        />
      </ListboxItem>
    </ListboxContent>
  </ListboxRoot>
</template>
