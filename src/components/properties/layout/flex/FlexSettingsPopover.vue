<script setup lang="ts">
import { PopoverClose, PopoverContent, PopoverPortal, PopoverRoot, PopoverTrigger } from 'reka-ui'
import { computed } from 'vue'

import type { SceneNode } from '@kalka/scene-graph'
import { useI18n, useLayoutControlsContext, useRetainedPopup } from '@kalka/vue'

import AppButton from '@/components/ui/button/AppButton.vue'
import { usePopoverUI } from '@/components/ui/overlay/popover'
import SegmentedControl from '@/components/ui/select/SegmentedControl.vue'

/** Figma's advanced auto layout settings: strokes, stacking and text baselines. */
const ctx = useLayoutControlsContext()
const { common, panels } = useI18n()
const { open, portalActive } = useRetainedPopup()
const popover = usePopoverUI({
  content: 'w-64 max-w-[calc(100vw-1rem)]',
  header: 'flex items-center justify-between border-b border-border px-3 py-2',
  body: 'flex flex-col gap-3 p-3'
})

function change(label: string, changes: Partial<SceneNode>) {
  ctx.editor.updateNodeWithUndo(ctx.node.id, changes, label)
}

/** The settings with two sides, each side naming what it stands for. */
const settings = computed(() => {
  const p = panels.value
  return [
    {
      testId: 'layout-strokes-in-layout',
      label: p.layoutStrokes,
      value: ctx.node.strokesIncludedInLayout ? 'included' : 'excluded',
      options: [
        { value: 'included', label: p.strokesIncludedInLayout },
        { value: 'excluded', label: p.strokesExcludedFromLayout }
      ],
      choose: (side: string) =>
        change('Change strokes in layout', { strokesIncludedInLayout: side === 'included' })
    },
    {
      testId: 'layout-canvas-stacking',
      label: p.canvasStacking,
      value: ctx.node.itemReverseZIndex ? 'first' : 'last',
      options: [
        { value: 'first', label: p.firstOnTop },
        { value: 'last', label: p.lastOnTop }
      ],
      choose: (side: string) =>
        change('Change canvas stacking', { itemReverseZIndex: side === 'first' })
    }
  ]
})

const onBaseline = computed(() => ctx.node.counterAxisAlign === 'BASELINE')
function toggleBaseline() {
  const counterAxisAlign = onBaseline.value ? 'MIN' : 'BASELINE'
  change('Toggle text baseline alignment', { counterAxisAlign })
}
</script>

<template>
  <PopoverRoot v-model:open="open">
    <PopoverTrigger as-child>
      <AppButton
        data-test-id="layout-advanced-settings"
        :aria-label="panels.advancedLayoutSettings"
      >
        <icon-hugeicons-sliders-horizontal class="size-3.5" />
      </AppButton>
    </PopoverTrigger>
    <PopoverPortal v-if="portalActive">
      <PopoverContent
        side="left"
        align="start"
        :side-offset="8"
        :aria-label="panels.advancedLayoutSettings"
        :class="popover.content"
      >
        <div :class="popover.header">
          <h3 class="text-xs font-semibold text-surface">{{ panels.advancedLayoutSettings }}</h3>
          <PopoverClose as-child>
            <AppButton :aria-label="common.close"><icon-hugeicons-x class="size-3.5" /></AppButton>
          </PopoverClose>
        </div>
        <div :class="popover.body">
          <div v-for="setting in settings" :key="setting.testId" class="flex flex-col gap-1">
            <span class="text-[11px] text-muted">{{ setting.label }}</span>
            <SegmentedControl
              :data-test-id="setting.testId"
              :model-value="setting.value"
              :options="setting.options"
              :label="setting.label"
              @change="setting.choose"
            />
          </div>
          <!-- Text sits on a line only where the flow runs across. -->
          <label
            v-if="ctx.node.layoutMode === 'HORIZONTAL'"
            class="flex cursor-pointer items-center gap-2 text-xs text-surface"
          >
            <input
              type="checkbox"
              class="accent-accent"
              data-test-id="layout-align-baseline"
              :checked="onBaseline"
              @change="toggleBaseline"
            />
            {{ panels.alignTextBaseline }}
          </label>
        </div>
      </PopoverContent>
    </PopoverPortal>
  </PopoverRoot>
</template>
