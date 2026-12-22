<script setup lang="ts">
import { computed } from 'vue'

import type { SceneNode } from '@kalka/scene-graph'
import { useI18n, type useTypography } from '@kalka/vue'

import NumberField from '@/components/inputs/NumberField.vue'
import PanelFieldGroup from '@/components/ui/panel/PanelFieldGroup.vue'
import PanelGrid from '@/components/ui/panel/PanelGrid.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'

/** Which way a text reads, and where it stops when it does not fit. */
const { node, text } = defineProps<{ node: SceneNode; text: ReturnType<typeof useTypography> }>()
const { panels } = useI18n()

const directions = computed(() => [
  { value: 'AUTO' as const, label: panels.value.auto },
  { value: 'LTR' as const, label: 'LTR' },
  { value: 'RTL' as const, label: 'RTL' }
])
const truncations = computed(() => [
  { value: 'DISABLED' as const, label: panels.value.truncationDisabled },
  { value: 'ENDING' as const, label: panels.value.truncationEnding }
])
</script>

<template>
  <PanelGrid class="mb-3" :columns="2">
    <PanelFieldGroup :label="panels.direction">
      <AppSelect
        :label="panels.direction"
        :options="directions"
        :model-value="node.textDirection"
        @update:model-value="text.setDirection"
      />
    </PanelFieldGroup>
    <PanelFieldGroup :label="panels.truncation">
      <AppSelect
        :label="panels.truncation"
        :options="truncations"
        :model-value="node.textTruncation"
        @update:model-value="text.setTruncation"
      />
    </PanelFieldGroup>
  </PanelGrid>
  <PanelFieldGroup v-if="node.textTruncation === 'ENDING'" class="mb-3" :label="panels.maxLines">
    <NumberField
      data-property="max-lines"
      :aria-label="panels.maxLines"
      :model-value="node.maxLines ?? 1"
      :min="1"
      :step="1"
      @update:model-value="text.updateProp('maxLines', Math.max(1, Math.round($event)))"
      @commit="(lines, before) => text.commitProp('maxLines', lines, before)"
    />
  </PanelFieldGroup>
</template>
