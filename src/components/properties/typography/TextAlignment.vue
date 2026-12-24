<script setup lang="ts">
import { computed } from 'vue'
import IconLeft from '~icons/hugeicons/align-left'
import IconRight from '~icons/hugeicons/align-right'
import IconMiddle from '~icons/hugeicons/align-vertical-justify-center'
import IconBottom from '~icons/hugeicons/align-vertical-justify-end'
import IconTop from '~icons/hugeicons/align-vertical-justify-start'
import IconCenter from '~icons/hugeicons/text-align-center'
import IconJustified from '~icons/hugeicons/text-align-justify-center'

import type { SceneNode } from '@kalka/scene-graph'
import { useI18n, type useTypography } from '@kalka/vue'

import IconSegments from '@/components/properties/fields/IconSegments.vue'

import TextDetails from './TextDetails.vue'

/** Where a text's lines sit in their box, then its less used settings behind a button, as in Figma. */
const { node, text } = defineProps<{ node: SceneNode; text: ReturnType<typeof useTypography> }>()
const { panels } = useI18n()

const horizontal = computed(() => [
  { value: 'LEFT' as const, label: panels.value.alignLeft, icon: IconLeft },
  { value: 'CENTER' as const, label: panels.value.alignCenterHorizontally, icon: IconCenter },
  { value: 'RIGHT' as const, label: panels.value.alignRight, icon: IconRight },
  { value: 'JUSTIFIED' as const, label: panels.value.justifyText, icon: IconJustified }
])
const vertical = computed(() => [
  { value: 'TOP' as const, label: panels.value.alignTop, icon: IconTop },
  { value: 'CENTER' as const, label: panels.value.alignCenterVertically, icon: IconMiddle },
  { value: 'BOTTOM' as const, label: panels.value.alignBottom, icon: IconBottom }
])
</script>

<template>
  <TextDetails :node="node" :text="text">
    <IconSegments
      class="min-w-0 flex-4"
      :label="panels.textAlignment"
      :segments="horizontal"
      :value="node.textAlignHorizontal"
      :preview="(side) => text.previewText(side && { textAlignHorizontal: side })"
      @choose="text.setAlign"
    />
    <IconSegments
      class="min-w-0 flex-3"
      :label="panels.verticalTextAlignment"
      :segments="vertical"
      :value="node.textAlignVertical"
      :preview="(side) => text.previewText(side && { textAlignVertical: side })"
      @choose="text.setVerticalAlign"
    />
  </TextDetails>
</template>
