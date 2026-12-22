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
import PanelFieldGroup from '@/components/ui/panel/PanelFieldGroup.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'

/** Which way a text reads and where its lines sit in their box. */
const { node, text } = defineProps<{ node: SceneNode; text: ReturnType<typeof useTypography> }>()
const { panels } = useI18n()

const directions = computed(() => [
  { value: 'AUTO' as const, label: panels.value.auto },
  { value: 'LTR' as const, label: 'LTR' },
  { value: 'RTL' as const, label: 'RTL' }
])
const horizontal = computed(() => [
  { value: 'LEFT' as const, label: panels.value.alignLeft, icon: IconLeft },
  { value: 'CENTER' as const, label: panels.value.alignCenterHorizontally, icon: IconCenter },
  { value: 'RIGHT' as const, label: panels.value.alignRight, icon: IconRight },
  { value: 'JUSTIFIED' as const, label: panels.value.textAlignment, icon: IconJustified }
])
const vertical = computed(() => [
  { value: 'TOP' as const, label: panels.value.alignTop, icon: IconTop },
  { value: 'CENTER' as const, label: panels.value.alignCenterVertically, icon: IconMiddle },
  { value: 'BOTTOM' as const, label: panels.value.alignBottom, icon: IconBottom }
])
</script>

<template>
  <div class="border-t border-border pt-3">
    <PanelFieldGroup class="mb-3" :label="panels.direction">
      <AppSelect
        :label="panels.direction"
        :options="directions"
        :model-value="node.textDirection"
        @update:model-value="text.setDirection"
      />
    </PanelFieldGroup>
    <PanelFieldGroup class="mb-3" :label="panels.textAlignment">
      <IconSegments
        :tips="false"
        :label="panels.textAlignment"
        :segments="horizontal"
        :value="node.textAlignHorizontal"
        :preview="(side) => text.previewText(side && { textAlignHorizontal: side })"
        @choose="text.setAlign"
      />
    </PanelFieldGroup>
    <PanelFieldGroup class="mb-3" :label="panels.verticalTextAlignment">
      <IconSegments
        :tips="false"
        :label="panels.verticalTextAlignment"
        :segments="vertical"
        :value="node.textAlignVertical"
        :preview="(side) => text.previewText(side && { textAlignVertical: side })"
        @choose="text.setVerticalAlign"
      />
    </PanelFieldGroup>
  </div>
</template>
