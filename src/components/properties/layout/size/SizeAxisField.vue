<script setup lang="ts">
import { computed } from 'vue'

import type { LayoutSizing } from '@kalka/scene-graph'
import { useI18n, useLayoutControlsContext } from '@kalka/vue'
import type { LayoutAxis, SizeLimitProp } from '@kalka/vue'

import FieldMenu from '@/components/properties/fields/FieldMenu.vue'
import FieldMenuTrigger from '@/components/properties/fields/FieldMenuTrigger.vue'
import VariableNumberField from '@/components/properties/VariableNumberField.vue'
import Tip from '@/components/ui/overlay/Tip.vue'

import { SIZE_LIMITS } from './limits'

/** A layer's width or height, with a menu for how that side sizes and for its limits. */
const { axis, icon, label } = defineProps<{ axis: LayoutAxis; icon: string; label: string }>()

const ctx = useLayoutControlsContext()
const { panels } = useI18n()

const sizing = computed(() => (axis === 'width' ? ctx.widthSizing : ctx.heightSizing))
const sizingName = computed(() => {
  const names: Record<LayoutSizing, string> = {
    FIXED: '',
    HUG: panels.value.sizingHugShort,
    FILL: panels.value.sizingFillShort
  }
  return names[sizing.value]
})

type Choice = LayoutSizing | SizeLimitProp
const choices = computed<{ value: Choice; label: string }[]>(() => [
  ...(axis === 'width' ? ctx.widthSizingOptions : ctx.heightSizingOptions),
  ...SIZE_LIMITS.filter((limit) => limit.axis === axis).map(({ add, prop, remove }) => ({
    value: prop,
    label: panels.value[ctx.node[prop] == null ? add : remove]
  }))
])

/** Choosing a limit switches it: on at the layer's current size, or off. */
function choose(choice: Choice) {
  if (choice === 'FIXED' || choice === 'HUG' || choice === 'FILL') ctx.setAxisSizing(axis, choice)
  else if (ctx.node[choice] == null) ctx.addSizeLimit(choice)
  else ctx.removeSizeLimit(choice)
}
</script>

<template>
  <FieldMenu :options="choices" :current="sizing" @choose="choose">
    <Tip :label="label">
      <VariableNumberField
        :icon="icon"
        :aria-label="label"
        :min="0"
        :model-value="Math.round(ctx.node[axis])"
        :node-id="ctx.node.id"
        :binding-path="axis"
        @update:model-value="ctx.updateAxisSize(axis, $event)"
        @commit="(value, previous) => ctx.commitAxisSize(axis, value, previous)"
        @cancel="ctx.cancelPreview"
      >
        <template #after-variable>
          <FieldMenuTrigger data-slot="sizing-trigger" :label="label" :text="sizingName" />
        </template>
      </VariableNumberField>
    </Tip>
  </FieldMenu>
</template>
