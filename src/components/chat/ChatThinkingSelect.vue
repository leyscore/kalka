<script setup lang="ts">
import { computed } from 'vue'

import { useAIMessages } from '@kalka/vue'

import { chatThinkingLevel } from '@/app/ai/chat/thinking'
import { THINKING_LEVELS } from '@/app/ai/models'
import { thinkingLevelNames } from '@/app/ai/models/thinking'
import ThinkingMeter from '@/components/chat/ThinkingMeter.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'
import { slotClasses } from '@/components/ui/styles'
import { chatProfileTheme } from '@/theme/chat/profile'
import { chatThinkingTheme } from '@/theme/chat/thinking'

/** How hard the model thinks about the next message. */
const t = useAIMessages()
const classes = slotClasses(chatThinkingTheme())
const control = slotClasses(chatProfileTheme(), { trigger: classes.trigger })
const names = computed(() => thinkingLevelNames(t.value))
const levels = computed(() =>
  THINKING_LEVELS.map((value) => ({ value, label: names.value[value] }))
)
const current = computed(() => names.value[chatThinkingLevel.value])
</script>

<template>
  <AppSelect
    v-model="chatThinkingLevel"
    data-test-id="chat-thinking-selector"
    :label="`${t.thinkingLevel}: ${current}`"
    :options="levels"
  >
    <template #trigger>
      <button type="button" :class="control.trigger">
        <ThinkingMeter :level="chatThinkingLevel" />
        <span :class="classes.label">{{ current }}</span>
        <icon-hugeicons-chevron-down :class="control.triggerChevron" aria-hidden="true" />
      </button>
    </template>
    <template #option-end="{ option: { value } }">
      <ThinkingMeter :level="value" :class="classes.option" />
    </template>
  </AppSelect>
</template>
