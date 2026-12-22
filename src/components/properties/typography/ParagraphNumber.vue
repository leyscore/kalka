<script setup lang="ts">
import type { Component } from 'vue'

import type { SceneNode } from '@kalka/scene-graph'
import type { useTypography } from '@kalka/vue'

import NumberField from '@/components/inputs/NumberField.vue'
import PanelFieldGroup from '@/components/ui/panel/PanelFieldGroup.vue'

/** One of a text's paragraph distances, in pixels. */
defineOptions({ inheritAttrs: false })
const { field, icon, label, min, node, text } = defineProps<{
  field: 'paragraphSpacing' | 'paragraphIndent' | 'listSpacing'
  label: string
  icon: Component
  min?: number
  node: SceneNode
  text: ReturnType<typeof useTypography>
}>()
</script>

<template>
  <PanelFieldGroup :label="label">
    <NumberField
      v-bind="$attrs"
      suffix="px"
      :aria-label="label"
      :model-value="node[field]"
      :min="min"
      @update:model-value="text.updateProp(field, $event)"
      @commit="(value, before) => text.commitProp(field, value, before)"
    >
      <template #icon><component :is="icon" class="size-3" /></template>
    </NumberField>
  </PanelFieldGroup>
</template>
