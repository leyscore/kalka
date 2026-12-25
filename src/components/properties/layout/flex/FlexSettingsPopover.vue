<script setup lang="ts">
import { computed } from 'vue'

import type { SceneNode } from '@kalka/scene-graph'
import { useI18n, useLayoutControlsContext } from '@kalka/vue'

import SettingsFlyout from '@/components/properties/panel/SettingsFlyout.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import SegmentedControl from '@/components/ui/select/SegmentedControl.vue'
import AppCheckRow from '@/components/ui/toggle/AppCheckRow.vue'

/** Figma's advanced auto layout settings: strokes, stacking and text baselines. */
const ctx = useLayoutControlsContext()
const { panels } = useI18n()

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
  <SettingsFlyout :heading="panels.advancedLayoutSettings">
    <template #trigger>
      <IconButton
        size="xs"
        class="-mr-[5px]"
        data-test-id="layout-advanced-settings"
        :label="panels.advancedLayoutSettings"
      >
        <icon-hugeicons-sliders-horizontal class="size-3.5" />
      </IconButton>
    </template>
    <div class="flex flex-col gap-3 p-3">
      <div v-for="setting in settings" :key="setting.testId" class="flex flex-col gap-1">
        <span class="text-2xs text-muted">{{ setting.label }}</span>
        <SegmentedControl
          :data-test-id="setting.testId"
          :model-value="setting.value"
          :options="setting.options"
          :label="setting.label"
          @change="setting.choose"
        />
      </div>
      <!-- Text sits on a line only where the flow runs across. -->
      <AppCheckRow
        v-if="ctx.node.layoutMode === 'HORIZONTAL'"
        data-test-id="layout-align-baseline"
        :label="panels.alignTextBaseline"
        :model-value="onBaseline"
        @update:model-value="toggleBaseline"
      />
    </div>
  </SettingsFlyout>
</template>
