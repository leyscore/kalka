<script setup lang="ts">
import type { PopoverContentProps } from 'reka-ui'

import { useAIMessages, useCommonMessages } from '@kalka/vue'

import AppPopover from '@/components/ui/overlay/AppPopover.vue'
import { usePopoverUI } from '@/components/ui/overlay/popover'
import { slotClasses } from '@/components/ui/styles'
import { chatModelMenuTheme } from '@/theme/chat/profile'

import type { ModelLine } from './lines'
import ModelList from './ModelList.vue'

/**
 * The menu a model is chosen from, the same in the chat, on Home and in Settings: the models with
 * a search, what the chosen one can be set to `beside` them, and the keys. Attributes go to it.
 */
defineOptions({ inheritAttrs: false })
const {
  align = 'start',
  chosen,
  label,
  lines,
  side
} = defineProps<{
  label: string
  lines: ModelLine[]
  /** The key of the line in use. */
  chosen?: string
  side: PopoverContentProps['side']
  align?: PopoverContentProps['align']
}>()
/** Sent with the key of each line picked, the one in use included. */
const emit = defineEmits<{ choose: [key: string] }>()
defineSlots<{ trigger(): unknown; beside?(): unknown; action?(): unknown }>()
const open = defineModel<boolean>('open', { default: false })

const t = useAIMessages()
const common = useCommonMessages()
const menu = slotClasses(chatModelMenuTheme())
const surface = usePopoverUI({ content: menu.menu }).content
</script>

<template>
  <AppPopover
    v-bind="$attrs"
    v-model:open="open"
    :side="side"
    :align="align"
    :collision-padding="8"
    :offset="6"
    :surface="surface"
    :aria-label="label"
  >
    <template #trigger><slot name="trigger" /></template>
    <div :class="menu.columns">
      <ModelList :chosen="chosen" :label="label" :lines="lines" @choose="emit('choose', $event)" />
      <slot name="beside" />
    </div>
    <div :class="menu.footer">
      <span :class="menu.keys" aria-hidden="true">
        <span><kbd :class="menu.key">↑↓</kbd> {{ t.menuMove }}</span>
        <span><kbd :class="menu.key">↵</kbd> {{ t.menuChoose }}</span>
        <span><kbd :class="menu.key">esc</kbd> {{ common.close }}</span>
      </span>
      <slot name="action" />
    </div>
  </AppPopover>
</template>
