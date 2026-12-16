<script setup lang="ts">
import { computed } from 'vue'

import {
  HOVER_EFFECTS,
  layerInteractionClasses,
  layerInteractionOf,
  PRESS_EFFECTS,
  type LayerInteraction
} from '@kalka/dom-css/export'
import { usePrototypeMessages, useSceneComputed } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import PanelSection from '@/components/ui/panel/PanelSection.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'
import { animationSection } from '@/theme/prototype/animation'

/**
 * The Prototype tab's hover and press effects: a layer grows, lifts or brightens under the
 * pointer and gives way when pressed, in the preview and on exported pages. Each is a class on
 * the layer that those pages style; the canvas stays still while editing.
 */
const { nodeId } = defineProps<{ nodeId: string }>()
const store = useEditorStore()
const m = usePrototypeMessages()
const ui = animationSection()

const current = useSceneComputed<LayerInteraction>(() => {
  const node = store.graph.getNode(nodeId)
  return node ? layerInteractionOf(node) : { hover: 'none', press: 'none' }
})

const HOVER_LABELS = {
  none: 'effectNone',
  grow: 'hoverGrow',
  lift: 'hoverLift',
  brighten: 'hoverBrighten'
} as const
const PRESS_LABELS = { none: 'effectNone', shrink: 'pressShrink' } as const

const hoverOptions = computed(() =>
  HOVER_EFFECTS.map((value) => ({ value, label: m.value[HOVER_LABELS[value]] }))
)
const pressOptions = computed(() =>
  PRESS_EFFECTS.map((value) => ({ value, label: m.value[PRESS_LABELS[value]] }))
)

function set(next: Partial<LayerInteraction>) {
  const node = store.graph.getNode(nodeId)
  if (!node) return
  const htmlClasses = layerInteractionClasses(node.htmlClasses, { ...current.value, ...next })
  store.updateNodeWithUndo(nodeId, { htmlClasses }, 'Change hover and press')
}
</script>

<template>
  <PanelSection :label="m.hoverPress" data-test-id="prototype-hover-press">
    <div class="flex flex-col gap-1">
      <div :class="ui.row()">
        <span :class="ui.rowLabel()">{{ m.onHover }}</span>
        <AppSelect
          :model-value="current.hover"
          :options="hoverOptions"
          :label="m.onHover"
          class="min-w-0 flex-1"
          data-property="hover-effect"
          @update:model-value="set({ hover: $event })"
        />
      </div>
      <div :class="ui.row()">
        <span :class="ui.rowLabel()">{{ m.onPress }}</span>
        <AppSelect
          :model-value="current.press"
          :options="pressOptions"
          :label="m.onPress"
          class="min-w-0 flex-1"
          data-property="press-effect"
          @update:model-value="set({ press: $event })"
        />
      </div>
    </div>
    <p v-if="current.hover !== 'none' || current.press !== 'none'" :class="ui.hint()">
      {{ m.hoverPressHint }}
    </p>
  </PanelSection>
</template>
