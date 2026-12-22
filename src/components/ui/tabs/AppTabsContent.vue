<script setup lang="ts">
import { TabsContent } from 'reka-ui'

import { useTabsPart, type TabsPart } from './part'

/**
 * A tab's panel. Hidden panels are unmounted, never kept alive: a settings form holding a
 * credential must not linger in the page once its tab is left.
 */
const {
  asChild,
  class: className,
  ui,
  value
} = defineProps<
  TabsPart<'content'> & {
    value: string
    asChild?: boolean
  }
>()
const classes = useTabsPart('content', () => ({ ui, class: className }))
</script>

<template>
  <TabsContent :value="value" :as-child="asChild" data-slot="content" :class="classes.content">
    <slot />
  </TabsContent>
</template>
