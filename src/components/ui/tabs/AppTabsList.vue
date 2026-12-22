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
 * Two pills glide behind the tabs: a solid one under the chosen tab and a faint one under the
 * pointer. A vertical list is a page's navigation, such as Settings, and takes roomier pills.
 */
const vertical = injectTabsRootContext().orientation.value === 'vertical'
const tab = '[role="tab"]'
useGlide(listElement, {
  items: tab,
  active: `${tab}[data-state="active"]`,
  pillClass: vertical ? glidePills.navActive : glidePills.active
})
useGlide(listElement, {
  items: tab,
  hover: true,
  pillClass: vertical ? glidePills.navHover : glidePills.hover
})
</script>

<template>
  <TabsList ref="list" :aria-label="label" data-slot="list" :class="classes.list">
    <slot />
  </TabsList>
</template>
