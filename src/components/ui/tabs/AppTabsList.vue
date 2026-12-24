<script setup lang="ts">
import { injectTabsRootContext, TabsList } from 'reka-ui'
import { computed, useTemplateRef } from 'vue'

import { useGlide } from '@/components/ui/motion/useGlide'
import { glidePills } from '@/theme/motion/glide'

import { useTabsPart, type TabsPart } from './part'

const {
  class: className,
  label,
  ui
} = defineProps<
  TabsPart<'list'> & {
    /** Names the row of tabs for assistive technology. */
    label: string
  }
>()
const classes = useTabsPart('list', () => ({ ui, class: className }))

const list = useTemplateRef<{ $el: HTMLElement }>('list')
const listElement = computed(() => list.value?.$el ?? null)
/**
 * A pill slides under the chosen tab. A vertical list is a page's navigation, such as Settings,
 * and takes a roomier one.
 */
const vertical = injectTabsRootContext().orientation.value === 'vertical'
useGlide(listElement, {
  active: '[role="tab"][data-state="active"]',
  pillClass: vertical ? glidePills.navActive : glidePills.active
})
</script>

<template>
  <TabsList ref="list" :aria-label="label" data-slot="list" :class="classes.list">
    <slot />
  </TabsList>
</template>
