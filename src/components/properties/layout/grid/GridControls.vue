<script setup lang="ts">
import IconAcross from '~icons/hugeicons/move-horizontal'
import IconDown from '~icons/hugeicons/move-vertical'

import { useLayoutControlsContext } from '@kalka/vue'

import NumberField from '@/components/inputs/NumberField.vue'

import GridTracks from './GridTracks.vue'

const ctx = useLayoutControlsContext()

const GAPS = [
  { prop: 'gridColumnGap', icon: IconAcross },
  { prop: 'gridRowGap', icon: IconDown }
] as const
</script>

<template>
  <GridTracks prop="gridTemplateColumns" />
  <GridTracks prop="gridTemplateRows" />
  <div class="mt-2 grid grid-cols-2 gap-1.5">
    <NumberField
      v-for="{ icon, prop } in GAPS"
      :key="prop"
      :min="0"
      :model-value="Math.round(ctx.node[prop])"
      @update:model-value="ctx.updateProp(prop, $event)"
      @commit="(value, previous) => ctx.commitProp(prop, value, previous)"
      @cancel="ctx.cancelPreview"
    >
      <template #icon><component :is="icon" class="size-3" /></template>
    </NumberField>
  </div>
</template>
