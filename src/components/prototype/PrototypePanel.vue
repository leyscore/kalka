<script setup lang="ts">
import { computed } from 'vue'

import { useSelectionState } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import { isScreenType } from '@/app/prototype/targets'
import { prototypePanel } from '@/theme/prototype/panel'

import AnimationSection from './AnimationSection.vue'
import HoverPressSection from './HoverPressSection.vue'
import InteractionsSection from './layer/InteractionsSection.vue'
import OverlaySection from './layer/OverlaySection.vue'
import ScrollSection from './layer/ScrollSection.vue'
import StartingPointSection from './layer/StartingPointSection.vue'
import PageSections from './page/PageSections.vue'

/**
 * Figma's Prototype tab: the selected layer's interactions, animation and scrolling, with a flow
 * starting point and overlay settings when it is a screen; the page's flows and prototype
 * settings when nothing is selected.
 */
const { state } = useEditorStore()
const { selectedNode: layer, selectedCount } = useSelectionState()
const { root } = prototypePanel()

/** Whether the layer sits on the page itself rather than inside a frame. */
const onPage = computed(() => layer.value?.parentId === state.currentPageId)
const isFrame = computed(() => !!layer.value && isScreenType(layer.value))
const isScreen = computed(() => onPage.value && isFrame.value)
</script>

<template>
  <div data-test-id="prototype-panel" :class="root()">
    <template v-if="layer && selectedCount === 1">
      <StartingPointSection v-if="isScreen" :screen="layer" />
      <InteractionsSection :layer="layer" />
      <AnimationSection :node-id="layer.id" />
      <HoverPressSection :node-id="layer.id" />
      <ScrollSection
        v-if="isFrame || !onPage"
        :layer="layer"
        :scrolls="isFrame"
        :inside="!onPage"
      />
      <OverlaySection v-if="isScreen" :screen="layer" />
    </template>
    <PageSections v-else-if="selectedCount === 0" />
  </div>
</template>
