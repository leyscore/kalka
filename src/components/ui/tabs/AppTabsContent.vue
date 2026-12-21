<script setup lang="ts">
import { TabsContent } from 'reka-ui'
import type { HTMLAttributes } from 'vue'

import { useSlotClasses } from '@/components/ui/styles'
import { tabs } from '@/theme/tabs/tabs'

/**
 * A tab's panel. Hidden panels are unmounted, never kept alive: a settings form holding a
 * credential must not linger in the page once its tab is left.
 */
const {
  asChild,
  class: className,
  ui,
  value
} = defineProps<{
  value: string
  asChild?: boolean
  class?: HTMLAttributes['class']
  ui?: { content?: string }
}>()
const classes = useSlotClasses(
  tabs,
  () => ui,
  () => ({ slot: 'content', class: className })
)
</script>

<template>
  <TabsContent :value="value" :as-child="asChild" data-slot="content" :class="classes.content">
    <slot />
  </TabsContent>
</template>
