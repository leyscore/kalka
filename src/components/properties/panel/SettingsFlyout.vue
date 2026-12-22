<script setup lang="ts">
import {
  PopoverAnchor,
  PopoverClose,
  PopoverContent,
  PopoverPortal,
  PopoverRoot,
  PopoverTrigger
} from 'reka-ui'
import type { VNode } from 'vue'

import { useI18n, useRetainedPopup } from '@kalka/vue'

import AppButton from '@/components/ui/button/AppButton.vue'
import { usePopoverUI } from '@/components/ui/overlay/popover'

/**
 * A titled card that opens to the left of the panel with the settings of one row or section.
 * It opens from its `trigger`, or beside an `anchor` when something else decides to open it.
 */
const {
  heading,
  label,
  persistent = false,
  width = 'w-64'
} = defineProps<{
  heading: string
  /** The card's accessible name, when it says more than the heading. */
  label?: string
  /** Stays open when focus moves elsewhere, such as to a picker the card opened. */
  persistent?: boolean
  width?: string
}>()
defineSlots<{
  default(): VNode[]
  trigger?(): VNode[]
  anchor?(): VNode[]
  icon?(): VNode[]
  /** A short remark beside the heading. */
  note?(): VNode[]
  footer?(): VNode[]
}>()

const open = defineModel<boolean>('open', { default: false })
const { portalActive } = useRetainedPopup(open)
const { common } = useI18n()
const card = usePopoverUI({
  content: `max-w-[calc(100vw-1rem)] ${width}`,
  header: 'flex items-center gap-1.5 border-b border-border px-3 py-2',
  footer: 'flex border-t border-border px-3 py-2'
})

function keepOpen(event: Event) {
  if (persistent) event.preventDefault()
}
</script>

<template>
  <PopoverRoot v-model:open="open">
    <PopoverTrigger v-if="$slots.trigger" as-child><slot name="trigger" /></PopoverTrigger>
    <PopoverAnchor v-else as-child><slot name="anchor" /></PopoverAnchor>
    <PopoverPortal v-if="portalActive">
      <PopoverContent
        :aria-label="label ?? heading"
        :class="card.content"
        align="start"
        side="left"
        :side-offset="8"
        @focus-outside="keepOpen"
      >
        <header :class="card.header">
          <slot name="icon" />
          <h3 class="truncate text-xs font-semibold text-surface">{{ heading }}</h3>
          <slot name="note" />
          <PopoverClose as-child>
            <AppButton class="ml-auto" :aria-label="common.close">
              <icon-hugeicons-x class="size-3.5" />
            </AppButton>
          </PopoverClose>
        </header>
        <slot />
        <footer v-if="$slots.footer" :class="card.footer"><slot name="footer" /></footer>
      </PopoverContent>
    </PopoverPortal>
  </PopoverRoot>
</template>
