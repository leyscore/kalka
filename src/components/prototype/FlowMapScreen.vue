<script setup lang="ts">
import { computed } from 'vue'

import { fontManager } from '@kalka/core/text'
import { rasterDocument, useSceneComputed } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import { flowMap } from '@/theme/prototype/flow-map'

/**
 * A screen of the flow map: the top of the screen as the canvas draws it, scaled into a card,
 * in a frame that runs no script and takes no click.
 */
const { screenId, width } = defineProps<{
  screenId: string
  /** The card's width in CSS pixels. */
  width: number
}>()
const store = useEditorStore()
const theme = flowMap()

/** The card's height, as shares of its width: at most, and while the screen cannot be drawn. */
const TALLEST = 0.75
const BLANK = 0.5

const page = useSceneComputed(() => {
  const faces = fontManager.browserFacesFor(store.graph.interVersion)
  return rasterDocument(store.graph, [screenId], faces)
})
const px = (value: number) => `${value}px`
const card = computed(() => {
  if (!page.value) return { width: px(width), height: px(width * BLANK) }
  const height = (page.value.height * width) / page.value.width
  return { width: px(width), height: px(Math.min(height, width * TALLEST)) }
})
</script>

<template>
  <div :class="theme.picture()" :style="card">
    <iframe
      v-if="page"
      sandbox=""
      tabindex="-1"
      aria-hidden="true"
      :srcdoc="page.html"
      :class="theme.page()"
      :style="{
        width: px(page.width),
        height: px(page.height),
        transform: `scale(${width / page.width})`
      }"
    />
  </div>
</template>
