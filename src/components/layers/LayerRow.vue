<script lang="ts">
import { slotClasses } from '@/components/ui/styles'
import { layerRow } from '@/theme/layers/tree'

export type LayerDropPosition = 'above' | 'below' | 'child'

export interface LayerRowProps {
  layer: LayerNode
  /** 1 for the page's own layers. */
  level: number
  foldable?: boolean
  expanded?: boolean
  selected?: boolean
  /** Whether the tree holds the keyboard focus. */
  focused?: boolean
  dragging?: boolean
  /** Where the layer being dragged goes when it is dropped on this row. */
  drop?: LayerDropPosition
  /** The layer's class (`.card`) or tag (`section`) in the page's HTML. */
  element?: string
  /** Design issues of the layer, or inside it, which show while it is closed. */
  issue?: LayerIssueMark
}

/** The states are attributes, so every row wears the same classes. */
const classes = slotClasses(layerRow())
</script>

<script setup lang="ts">
import { computed } from 'vue'

import { useI18n, type LayerNode } from '@kalka/vue'

import type { LayerIssueMark } from '@/app/editor/design-check/layers'
import { isComponentLayer, layerIcon } from '@/app/editor/icons/layers'
import LayerIssue from '@/components/design-check/LayerIssueMark.vue'
import Tip from '@/components/ui/overlay/Tip.vue'
import { LAYER_INDENT, LAYER_ROW_HEIGHT, layerElementMark } from '@/theme/layers/tree'

import LayerFold from './LayerFold.vue'

const { layer, level, foldable, expanded, selected, focused, dragging, drop, element, issue } =
  defineProps<LayerRowProps>()
const emit = defineEmits<{
  fold: []
  toggleLock: []
  toggleVisibility: []
  rename: []
}>()

const { menu } = useI18n()

const kind = computed(() => {
  if (layer.slot) return 'slot'
  return isComponentLayer(layer) ? 'component' : undefined
})
const lockLabel = computed(() => (layer.locked ? menu.value.unlock : menu.value.lock))
const visibilityLabel = computed(() => (layer.visible ? menu.value.hide : menu.value.show))

const inset = computed(() => (level - 1) * LAYER_INDENT)
const rowStyle = computed(() => ({
  height: `${LAYER_ROW_HEIGHT}px`,
  paddingLeft: `${inset.value}px`
}))
/** A line from where the dropped layer will start, or a box around where its children are. */
const dropStyle = computed(() =>
  drop === 'child'
    ? { left: `${inset.value + LAYER_INDENT}px`, right: '4px' }
    : { left: `${inset.value}px`, width: `calc(100% - ${inset.value}px)` }
)
</script>

<template>
  <div
    data-test-id="layers-item"
    data-slot="row"
    :data-selected="selected || undefined"
    :data-focused="focused || undefined"
    :data-dragging="dragging || undefined"
    :data-hidden="!layer.visible || undefined"
    :data-drop-position="drop === 'child' ? drop : undefined"
    :class="classes.root"
    :style="rowStyle"
    @dblclick="emit('rename')"
  >
    <LayerFold :name="layer.name" :foldable :expanded @toggle="emit('fold')" />
    <component :is="layerIcon(layer)" data-slot="icon" :data-kind="kind" :class="classes.icon" />
    <span data-slot="label" :data-kind="kind" :class="classes.name">{{ layer.name }}</span>
    <span
      v-if="element"
      data-slot="html-mark"
      :data-kind="element.startsWith('.') ? 'class' : 'tag'"
      :class="layerElementMark()"
    >
      {{ element }}
    </span>
    <LayerIssue v-if="issue && (issue.own || !expanded)" :mark="issue" />

    <span
      data-slot="actions"
      :data-persistent="layer.locked || !layer.visible || undefined"
      :class="classes.actions"
    >
      <Tip :label="lockLabel">
        <button
          type="button"
          data-slot="action"
          :aria-label="lockLabel"
          :class="classes.action"
          @pointerdown.stop
          @click.stop="emit('toggleLock')"
        >
          <icon-hugeicons-lock
            v-if="layer.locked"
            data-slot="action-icon"
            data-active
            :class="classes.actionIcon"
          />
          <icon-hugeicons-square-unlock-01
            v-else
            data-slot="action-icon"
            :class="classes.actionIcon"
          />
        </button>
      </Tip>
      <Tip :label="visibilityLabel">
        <button
          type="button"
          data-slot="action"
          :aria-label="visibilityLabel"
          :class="classes.action"
          @pointerdown.stop
          @click.stop="emit('toggleVisibility')"
        >
          <icon-hugeicons-eye
            v-if="layer.visible"
            data-slot="action-icon"
            :class="classes.actionIcon"
          />
          <icon-hugeicons-eye-off
            v-else
            data-slot="action-icon"
            data-active
            :class="classes.actionIcon"
          />
        </button>
      </Tip>
    </span>

    <div
      v-if="drop"
      data-slot="drop-indicator"
      :data-drop-position="drop"
      :class="classes.drop"
      :style="dropStyle"
    />
  </div>
</template>
