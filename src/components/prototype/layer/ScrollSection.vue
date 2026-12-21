<script setup lang="ts">
import type { SceneNode } from '@kalka/scene-graph'
import { usePrototypeMessages } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import { overflowOptions, scrollBehaviorOptions } from '@/components/prototype/options'
import PanelSection from '@/components/ui/panel/PanelSection.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'

/** How a frame scrolls its content, and how a layer moves while the frame around it scrolls. */
const { layer } = defineProps<{
  layer: SceneNode
  /** The layer is a frame, so its content can scroll. */
  scrolls: boolean
  /** The layer is inside a frame, so it can stay put while that one scrolls. */
  inside: boolean
}>()
const store = useEditorStore()
const m = usePrototypeMessages()

function set(changes: Partial<SceneNode>, label: string) {
  store.updateNodeWithUndo(layer.id, changes, label)
}
</script>

<template>
  <PanelSection :label="m.scrollBehavior">
    <AppSelect
      v-if="scrolls"
      data-property="prototype-overflow"
      :label="m.overflow"
      :options="overflowOptions(m)"
      :model-value="layer.overflowDirection"
      @update:model-value="set({ overflowDirection: $event }, 'Change scrolling')"
    />
    <AppSelect
      v-if="inside"
      class="mt-1"
      data-property="prototype-scroll-position"
      :label="m.position"
      :options="scrollBehaviorOptions(m)"
      :model-value="layer.scrollBehavior"
      @update:model-value="set({ scrollBehavior: $event }, 'Change scroll position')"
    />
  </PanelSection>
</template>
