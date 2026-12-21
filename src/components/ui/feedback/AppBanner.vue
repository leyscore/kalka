<script setup lang="ts">
import { useLocalStorage } from '@vueuse/core'
import { tv } from 'tailwind-variants'

import { useSlotClasses, type ThemeUI } from '@/components/ui/styles'
import theme from '@/theme/feedback/banner'

/**
 * A strip of news across the top of a view. With a `storageKey` it gets a dismiss button and
 * stays dismissed on this device; without one it cannot be closed.
 */
const props = defineProps<{ storageKey?: string; ui?: ThemeUI<typeof theme> }>()
const banner = tv(theme)
const classes = useSlotClasses(banner, () => props.ui)
const dismissed = props.storageKey ? useLocalStorage(props.storageKey, false) : undefined
</script>

<template>
  <div v-if="!dismissed" data-slot="banner" role="status" :class="classes.root">
    <span :class="classes.content"><slot /></span>
    <button
      v-if="props.storageKey"
      type="button"
      data-slot="banner-dismiss"
      :class="classes.dismiss"
      @click="dismissed = true"
    >
      <slot name="dismiss" />
    </button>
  </div>
</template>
