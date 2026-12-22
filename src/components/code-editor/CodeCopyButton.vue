<script setup lang="ts">
import { useClipboard } from '@vueuse/core'

import { useCommonMessages } from '@kalka/vue'

import AppButton from '@/components/ui/button/AppButton.vue'
import Tip from '@/components/ui/overlay/Tip.vue'

/**
 * Copies code, and shows a tick for a moment afterwards. Named, it is its icon alone, with the
 * name as its tip; otherwise it says Copy.
 */
const { text, name } = defineProps<{ text: string; name?: string }>()
defineOptions({ inheritAttrs: false })
const common = useCommonMessages()
const { copy, copied } = useClipboard({ copiedDuring: 2000 })
</script>

<template>
  <Tip :label="name ?? ''" :disabled="!name">
    <AppButton v-bind="$attrs" size="xs" :shape="name ? 'square' : 'rounded'" @click="copy(text)">
      <icon-hugeicons-check v-if="copied" class="size-3 text-[var(--color-success)]" />
      <slot v-else><icon-hugeicons-copy class="size-3" /></slot>
      <template v-if="!name">{{ copied ? common.copied : common.copy }}</template>
    </AppButton>
  </Tip>
</template>
