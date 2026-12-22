<script setup lang="ts">
import { computed, nextTick, useTemplateRef, watch, type ComponentPublicInstance } from 'vue'

import { useSceneComputed } from '@kalka/vue'

import { useDocumentViewOnly } from '@/app/collab/view-only'
import { useEditorStore } from '@/app/editor/active-store'
import { takeLayoutGuides } from '@/app/editor/design-panel/subject'

import { shownSections, type SectionTarget } from './sections'

/** The sections that apply to what is selected, in the panel's order. */
const {
  hidden = [],
  layer = null,
  reveal = null
} = defineProps<{
  layer?: SectionTarget['layer']
  /** Sections left out for now, by key. */
  hidden?: readonly string[]
  /** The section just opened, brought into view. */
  reveal?: string | null
}>()

const store = useEditorStore()
const viewOnly = useDocumentViewOnly()
const guides = useSceneComputed(() => takeLayoutGuides(store.getSelectedNodes()))
const sections = computed(() =>
  shownSections({
    layer,
    guides: guides.value,
    viewOnly: viewOnly.value
  }).filter(({ section }) => !hidden.includes(section))
)

const mounted = useTemplateRef<ComponentPublicInstance[]>('mounted')
watch(
  () => reveal,
  async (section) => {
    if (!section) return
    await nextTick()
    const key = sections.value.find((shown) => shown.section === section)?.key
    const element = mounted.value?.find(({ $ }) => $.vnode.key === key)?.$el
    if (element instanceof HTMLElement) element.scrollIntoView({ block: 'nearest' })
  }
)
</script>

<template>
  <component
    :is="section.is"
    v-for="section in sections"
    ref="mounted"
    :key="section.key"
    v-bind="section.props"
  />
</template>
