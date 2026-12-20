<script setup lang="ts">
import { computed } from 'vue'

import { fontManager } from '@kalka/core/text'
import { rasterDocument } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'

/**
 * A screen of the flow map: the top of the screen as the canvas draws it, scaled into a card,
 * in a frame that runs no script and takes no click.
 */
const { screenId, width } = defineProps<{
  screenId: string
  /** The card's width in CSS pixels. */
  width: number
}>()

/** The most of a screen's height shown, as a share of the card's width. */
const MAX_ASPECT = 0.75

const store = useEditorStore()

const page = computed(() => {
  void store.state.sceneVersion
  return rasterDocument(
    store.graph,
    [screenId],
    fontManager.browserFacesFor(store.graph.interVersion)
  )
})

const scale = computed(() => (page.value ? width / page.value.width : 1))
const height = computed(() =>
  page.value ? Math.min(page.value.height * scale.value, width * MAX_ASPECT) : width * 0.5
)
</script>

<template>
  <div
    class="relative overflow-hidden rounded-md bg-panel-field"
    :style="{ width: `${width}px`, height: `${height}px` }"
  >
    <iframe
      v-if="page"
      :srcdoc="page.html"
      sandbox=""
      tabindex="-1"
      aria-hidden="true"
      class="pointer-events-none absolute top-0 left-0 origin-top-left border-0"
      :style="{
        width: `${page.width}px`,
        height: `${page.height}px`,
        transform: `scale(${scale})`
      }"
    />
  </div>
</template>
