<script setup lang="ts">
import { onMounted, useTemplateRef } from 'vue'

import { useI18n, type LayerNode, type useInlineRename } from '@kalka/vue'

import { layerIcon } from '@/app/editor/icons/layers'
import { LAYER_INDENT, LAYER_ROW_HEIGHT, layerRenameRow } from '@/theme/layers/tree'

import LayerFold from './LayerFold.vue'

/** A layer's row while its name is being typed. */
const { layer, level, foldable, expanded, edit } = defineProps<{
  layer: LayerNode
  level: number
  foldable?: boolean
  expanded?: boolean
  edit: Pick<ReturnType<typeof useInlineRename<string>>, 'commit' | 'focusInput' | 'onKeydown'>
}>()
const emit = defineEmits<{ fold: [] }>()

const { rename } = useI18n()
const { root, icon, field: fieldClass } = layerRenameRow()
const field = useTemplateRef('field')
onMounted(() => void edit.focusInput(field.value))
</script>

<template>
  <div
    data-slot="rename-row"
    :class="root()"
    :style="{ height: `${LAYER_ROW_HEIGHT}px`, paddingLeft: `${(level - 1) * LAYER_INDENT}px` }"
  >
    <LayerFold :name="layer.name" :foldable :expanded @toggle="emit('fold')" />
    <component :is="layerIcon(layer)" data-slot="rename-icon" :class="icon()" />
    <input
      ref="field"
      data-layer-edit
      data-test-id="layers-item-input"
      data-slot="rename-input"
      :aria-label="rename.layerName"
      :class="fieldClass()"
      :value="layer.name"
      @blur="edit.commit(layer.id, $event)"
      @keydown.stop="edit.onKeydown"
    />
  </div>
</template>
