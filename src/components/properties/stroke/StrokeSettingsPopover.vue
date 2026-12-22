<script setup lang="ts">
import { PopoverClose, PopoverContent, PopoverPortal, PopoverRoot, PopoverTrigger } from 'reka-ui'

import type { Stroke } from '@kalka/scene-graph'
import { useI18n, useRetainedPopup } from '@kalka/vue'

import AppButton from '@/components/ui/button/AppButton.vue'
import { usePopoverUI } from '@/components/ui/overlay/popover'

import StrokeDashControls from './StrokeDashControls.vue'
import StrokeDrawControls from './StrokeDrawControls.vue'
import StrokeGeometryControls from './StrokeGeometryControls.vue'

/** The rest of a stroke's settings: dashes, brush and width, ends and joins. */
const { stroke } = defineProps<{
  /** The stroke whose dashes to edit; left out when the layers have different ones. */
  stroke?: Stroke
}>()
const emit = defineEmits<{ patch: [changes: Partial<Stroke>] }>()

const { common, panels } = useI18n()
const { open, portalActive } = useRetainedPopup()
const classes = usePopoverUI({
  content: 'w-64 max-w-[calc(100vw-1rem)]',
  header: 'flex items-center justify-between border-b border-border px-3 py-2',
  body: 'flex flex-col gap-3 p-3'
})
</script>

<template>
  <PopoverRoot v-model:open="open">
    <PopoverTrigger as-child>
      <AppButton data-property="stroke-settings" :aria-label="panels.strokeSettings">
        <icon-hugeicons-sliders-horizontal class="size-3.5" />
      </AppButton>
    </PopoverTrigger>
    <PopoverPortal v-if="portalActive">
      <PopoverContent
        align="start"
        side="left"
        :side-offset="8"
        :aria-label="panels.strokeSettings"
        :class="classes.content"
      >
        <div :class="classes.header">
          <h3 class="text-xs font-semibold text-surface">{{ panels.strokeSettings }}</h3>
          <PopoverClose as-child>
            <AppButton :aria-label="common.close">
              <icon-hugeicons-x class="size-3.5" />
            </AppButton>
          </PopoverClose>
        </div>
        <div :class="classes.body">
          <StrokeDashControls v-if="stroke" :stroke="stroke" @patch="emit('patch', $event)" />
          <StrokeDrawControls />
          <StrokeGeometryControls />
        </div>
      </PopoverContent>
    </PopoverPortal>
  </PopoverRoot>
</template>
