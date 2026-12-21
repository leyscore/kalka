<script setup lang="ts">
import { refAutoReset } from '@vueuse/core'
import { CollapsibleContent, CollapsibleRoot, CollapsibleTrigger } from 'reka-ui'
import { computed, ref, watch } from 'vue'

import { useAIMessages } from '@kalka/vue'

import type { ReasoningDisplay } from '@/app/settings/preferences/store'
import ChatMarkdown from '@/components/chat/ChatMarkdown.vue'
import { slotClasses } from '@/components/ui/styles'
import { chatReasoningTheme } from '@/theme/chat/turn'
import { collapsibleContentMotion } from '@/theme/collapsible/collapsible'

/** A model's thoughts, folded or open as the settings say until the person decides for this one. */
const {
  display = 'collapsed',
  streaming = false,
  text
} = defineProps<{ text: string; display?: ReasoningDisplay; streaming?: boolean }>()

const t = useAIMessages()
const classes = slotClasses(chatReasoningTheme())

/** Finished thoughts stay in view for a moment before they fold by themselves. */
const LINGER_MS = 1000
const lingering = refAutoReset(false, LINGER_MS)
const chosen = ref<boolean | null>(null)
const open = computed(() => {
  if (chosen.value !== null) return chosen.value
  if (display === 'while-thinking') return streaming || lingering.value
  return display === 'expanded'
})

/** Measured while the block streams; a restored conversation does not know how long it took. */
const seconds = ref<number | null>(null)
let startedAt = streaming ? performance.now() : null
watch(
  () => streaming,
  (thinking) => {
    lingering.value = !thinking
    if (thinking) startedAt ??= performance.now()
    else if (startedAt !== null) {
      seconds.value = Math.max(1, Math.round((performance.now() - startedAt) / 1000))
    }
  }
)
watch(
  () => display,
  () => (lingering.value = false)
)
const label = computed(() => {
  if (streaming) return t.value.thinking
  return seconds.value === null ? t.value.reasoning : t.value.thoughtFor({ seconds: seconds.value })
})
</script>

<template>
  <CollapsibleRoot
    :class="classes.root"
    :open="open"
    :unmount-on-hide="false"
    @update:open="chosen = $event"
  >
    <CollapsibleTrigger
      :class="classes.trigger"
      data-slot="chat-reasoning-trigger"
      :data-streaming="streaming || undefined"
    >
      <icon-hugeicons-brain :class="classes.mark" aria-hidden="true" />
      <span :class="classes.label">{{ label }}</span>
      <icon-hugeicons-loader-circle v-if="streaming" :class="classes.spinner" aria-hidden="true" />
      <icon-hugeicons-chevron-down v-else :class="classes.chevron" aria-hidden="true" />
    </CollapsibleTrigger>
    <CollapsibleContent :class="collapsibleContentMotion" data-slot="chat-reasoning-content">
      <div :class="classes.thoughts">
        <ChatMarkdown
          surface="reasoning"
          :content="text"
          :mode="streaming ? 'streaming' : 'static'"
        />
      </div>
    </CollapsibleContent>
  </CollapsibleRoot>
</template>
