<script setup lang="ts">
import { computed, useTemplateRef } from 'vue'
import IconAcross from '~icons/hugeicons/align-horizontal-space-between'
import IconDown from '~icons/hugeicons/align-vertical-space-between'

import { useI18n, useLayoutControlsContext, vTestId } from '@kalka/vue'

import FieldMenu from '@/components/properties/fields/FieldMenu.vue'
import FieldMenuTrigger from '@/components/properties/fields/FieldMenuTrigger.vue'
import VariableNumberField from '@/components/properties/VariableNumberField.vue'

/** The gap between the layers of a flow, or between its lines once it wraps. */
const { axis } = defineProps<{ axis: 'primary' | 'counter' }>()

const ctx = useLayoutControlsContext()
const { panels } = useI18n()
const field = useTemplateRef('field')

const SPACING = {
  primary: { prop: 'itemSpacing', testId: 'layout-gap-input' },
  counter: { prop: 'counterAxisSpacing', testId: 'layout-cross-gap-input' }
} as const
const spacing = computed(() => SPACING[axis])

const runsAcross = computed(() => (ctx.node.layoutMode === 'HORIZONTAL') === (axis === 'primary'))
const icon = computed(() => (runsAcross.value ? IconAcross : IconDown))
const label = computed(() =>
  runsAcross.value ? panels.value.horizontalGap : panels.value.verticalGap
)

/** Only the gap of a flow that does not wrap can spread the layers over the whole frame. */
const canSpread = computed(() => axis === 'primary' && ctx.node.layoutWrap !== 'WRAP')
const spreads = computed(() => canSpread.value && ctx.gapAuto)
const choices = computed(() => [
  { value: 'FIXED' as const, label: String(Math.round(ctx.node.itemSpacing)) },
  // Named as Figma's Space between, which someone coming from Figma looks for.
  { value: 'AUTO' as const, label: panels.value.gapSpaceBetween }
])
</script>

<template>
  <FieldMenu
    :options="choices"
    :current="spreads ? 'AUTO' : 'FIXED'"
    :disabled="!canSpread"
    @choose="ctx.setGapAuto($event === 'AUTO')"
  >
    <div ref="field" class="min-w-0">
      <div
        v-if="spreads"
        class="flex h-[26px] items-center rounded border border-border bg-input focus-within:border-panel-focus"
        v-test-id="spacing.testId"
      >
        <span class="px-[5px] text-muted"><component :is="icon" class="size-3.5" /></span>
        <span class="min-w-0 flex-1 truncate text-xs text-surface">{{ panels.auto }}</span>
        <FieldMenuTrigger
          data-test-id="layout-gap-menu"
          :label="label"
          :anchor="field ?? undefined"
        />
      </div>
      <VariableNumberField
        v-else
        :data-test-id="spacing.testId"
        :aria-label="label"
        :min="0"
        :model-value="Math.round(ctx.node[spacing.prop])"
        :node-id="ctx.node.id"
        :binding-path="spacing.prop"
        @update:model-value="ctx.updateProp(spacing.prop, $event)"
        @commit="(value, previous) => ctx.commitProp(spacing.prop, value, previous)"
        @cancel="ctx.cancelPreview"
      >
        <template #icon><component :is="icon" class="size-3.5" /></template>
        <template v-if="canSpread" #after-variable>
          <FieldMenuTrigger
            data-test-id="layout-gap-menu"
            :label="label"
            :anchor="field ?? undefined"
          />
        </template>
      </VariableNumberField>
    </div>
  </FieldMenu>
</template>
