<script setup lang="ts">
import { computed } from 'vue'

import { useSceneComputed } from '@kalka/vue'

import { useDocumentViewOnly } from '@/app/collab/view-only'
import { useEditorStore } from '@/app/editor/active-store'
import { takeLayoutGuides } from '@/app/editor/design-panel/subject'

import { shownSections, type SectionTarget } from './sections'

/** The sections that apply to what is selected, in the panel's order. */
const { layer = null } = defineProps<{ layer?: SectionTarget['layer'] }>()

const store = useEditorStore()
const viewOnly = useDocumentViewOnly()
const guides = useSceneComputed(() => takeLayoutGuides(store.getSelectedNodes()))
const sections = computed(() =>
  shownSections({ layer, guides: guides.value, viewOnly: viewOnly.value })
)
</script>

<template>
  <component
    :is="section.is"
    v-for="section in sections"
    :key="section.key"
    v-bind="section.props"
  />
</template>
