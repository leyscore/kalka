<script setup lang="ts">
import { useClipboard } from '@vueuse/core'
import { tv } from 'tailwind-variants'

import IconButton from '@/components/ui/button/IconButton.vue'
import { useSlotClasses, type ThemeUI } from '@/components/ui/styles'
import theme from '@/theme/input/copy-field'

/** Text to copy, such as a command or an address, with a copy button that briefly confirms. */
const { look = 'command', ui } = defineProps<{
  value: string
  /** What the button says, and what it says for a moment after copying. */
  copyLabel: string
  copiedLabel: string
  look?: keyof (typeof theme)['variants']['look']
  ui?: ThemeUI<typeof theme>
}>()
const copyField = tv(theme)
const classes = useSlotClasses(
  () => copyField({ look: look }),
  () => ui
)
const { copy, copied } = useClipboard({ copiedDuring: 1500 })
</script>

<template>
  <div data-slot="copy-field" :data-look="look" :class="classes.root">
    <code :class="classes.value">{{ value }}</code>
    <IconButton
      data-slot="copy-field-button"
      :label="copied ? copiedLabel : copyLabel"
      :class="classes.copy"
      @click="copy(value)"
    >
      <icon-hugeicons-tick-02 v-if="copied" class="size-3.5 text-success" />
      <icon-hugeicons-copy-01 v-else class="size-3.5" />
    </IconButton>
  </div>
</template>
