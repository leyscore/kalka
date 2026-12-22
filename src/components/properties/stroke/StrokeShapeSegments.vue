<script lang="ts">
import type { Component } from 'vue'
import LineArrowIcon from '~icons/hugeicons/arrow-right-01'
import CircleIcon from '~icons/hugeicons/circle'
import MiterIcon from '~icons/hugeicons/corner-up-right'
import MinusIcon from '~icons/hugeicons/minus'
import SquareIcon from '~icons/hugeicons/square'
import BevelIcon from '~icons/hugeicons/triangle'

/** What draws each cap and join. The filled shapes look larger than the lines, so they are smaller. */
const ICONS: Record<string, { icon: Component; size: string } | undefined> = {
  NONE: { icon: MinusIcon, size: 'size-3' },
  ROUND: { icon: CircleIcon, size: 'size-2.5' },
  SQUARE: { icon: SquareIcon, size: 'size-2.5' },
  ARROW_LINES: { icon: LineArrowIcon, size: 'size-3' },
  ARROW_EQUILATERAL: { icon: BevelIcon, size: 'size-2.5' },
  MITER: { icon: MiterIcon, size: 'size-3' },
  BEVEL: { icon: BevelIcon, size: 'size-2.5' }
}
</script>

<script setup lang="ts" generic="T extends string">
import { MIXED, type MixedValue } from '@kalka/vue'

import Tip from '@/components/ui/overlay/Tip.vue'
import SegmentedControl from '@/components/ui/select/SegmentedControl.vue'

/** A stroke's caps or joins to choose from; none is chosen when the layers differ. */
const { options, value } = defineProps<{
  value: MixedValue<T>
  options: { value: T; label: string }[]
  label: string
}>()
const emit = defineEmits<{ choose: [value: T] }>()

function choose(picked: string) {
  const option = options.find((candidate) => candidate.value === picked)
  if (option) emit('choose', option.value)
}
</script>

<template>
  <SegmentedControl
    :label="label"
    :options="options"
    :model-value="value === MIXED ? 'MIXED' : value"
    @update:model-value="choose"
  >
    <template #option="{ option }">
      <Tip :label="option.label">
        <component :is="ICONS[option.value]?.icon" :class="ICONS[option.value]?.size" />
      </Tip>
    </template>
  </SegmentedControl>
</template>
