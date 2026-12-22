<script setup lang="ts">
import { computed } from 'vue'

import { useI18n, useLayoutControlsContext } from '@kalka/vue'

import FieldMenu from '@/components/properties/fields/FieldMenu.vue'
import FieldMenuTrigger from '@/components/properties/fields/FieldMenuTrigger.vue'
import VariableNumberField from '@/components/properties/VariableNumberField.vue'
import Tip from '@/components/ui/overlay/Tip.vue'

import type { SizeLimit } from './limits'

/** A minimum or maximum the layer has, with a menu to match its current size or to remove it. */
const { limit } = defineProps<{ limit: SizeLimit }>()

const ctx = useLayoutControlsContext()
const { panels } = useI18n()
const label = computed(() => panels.value[limit.short])
const actions = computed(() => [
  { value: 'CURRENT' as const, label: panels.value[limit.setToCurrent] },
  { value: 'REMOVE' as const, label: panels.value[limit.remove] }
])

function run(action: 'CURRENT' | 'REMOVE') {
  if (action === 'REMOVE') ctx.removeSizeLimit(limit.prop)
  else ctx.setSizeLimitToCurrent(limit.prop)
}
</script>

<template>
  <FieldMenu :options="actions" @choose="run">
    <Tip :label="label">
      <VariableNumberField
        :icon="label"
        :aria-label="label"
        :min="0"
        :model-value="Math.round(ctx.node[limit.prop] ?? 0)"
        :node-id="ctx.node.id"
        :binding-path="limit.prop"
        @update:model-value="ctx.updateSizeLimit(limit.prop, $event)"
        @commit="(value, previous) => ctx.commitSizeLimit(limit.prop, value, previous)"
        @cancel="ctx.cancelPreview"
      >
        <template #after-variable>
          <FieldMenuTrigger data-slot="limit-trigger" :label="label" />
        </template>
      </VariableNumberField>
    </Tip>
  </FieldMenu>
</template>
