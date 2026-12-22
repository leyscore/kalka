<script setup lang="ts">
import { computed } from 'vue'

import { useI18n, type useAppearance } from '@kalka/vue'

import LayerNumberField from '@/components/properties/fields/LayerNumberField.vue'

/** One radius for every corner of the selection; corners that differ read as mixed. */
const { appearance } = defineProps<{
  appearance: ReturnType<typeof useAppearance>
}>()
const { panels } = useI18n()
const nodeId = computed(() => (appearance.isMulti.value ? undefined : appearance.node.value?.id))
</script>

<template>
  <LayerNumberField
    path="cornerRadius"
    :paths="appearance.cornerRadiusBindingPaths.value"
    :node-id="nodeId"
    :label="panels.radius"
    :model-value="appearance.cornerRadiusValue.value"
    :min="0"
    @update:model-value="appearance.updateUniformRadius"
    @commit="appearance.commitUniformRadius"
  >
    <template #icon><icon-hugeicons-square-round-corner class="size-3" /></template>
  </LayerNumberField>
</template>
