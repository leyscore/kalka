<script setup lang="ts">
import { computed } from 'vue'
import IconBottom from '~icons/hugeicons/panel-bottom'
import IconLeft from '~icons/hugeicons/panel-left'
import IconRight from '~icons/hugeicons/panel-right'
import IconTop from '~icons/hugeicons/panel-top'
import IconVertical from '~icons/hugeicons/separator-horizontal'
import IconHorizontal from '~icons/hugeicons/separator-vertical'

import { useI18n, useLayoutControlsContext } from '@kalka/vue'

import VariableNumberField from '@/components/properties/VariableNumberField.vue'
import IconButton from '@/components/ui/button/IconButton.vue'

const ctx = useLayoutControlsContext()
const { panels } = useI18n()

const SIDES = [
  { prop: 'paddingTop', icon: IconTop },
  { prop: 'paddingRight', icon: IconRight },
  { prop: 'paddingBottom', icon: IconBottom },
  { prop: 'paddingLeft', icon: IconLeft }
] as const

/** One field for two opposite sides, while they match. */
const pairs = [
  {
    prop: 'paddingLeft' as const,
    icon: IconHorizontal,
    testId: 'layout-horizontal-padding-input',
    update: ctx.setHorizontalPadding,
    commit: ctx.commitHorizontalPadding
  },
  {
    prop: 'paddingTop' as const,
    icon: IconVertical,
    testId: 'layout-vertical-padding-input',
    update: ctx.setVerticalPadding,
    commit: ctx.commitVerticalPadding
  }
]
const sides = SIDES.map(({ icon, prop }) => ({
  prop,
  icon,
  testId: undefined,
  update: (value: number) => ctx.updateProp(prop, value),
  commit: (value: number, previous: number) => ctx.commitProp(prop, value, previous)
}))

const paired = computed(() => ctx.hasSymmetricPadding && !ctx.showIndividualPadding)
const fields = computed(() => (paired.value ? pairs : sides))
</script>

<template>
  <div class="flex items-start gap-1.5">
    <div class="min-w-0 flex-1">
      <div :key="String(paired)" class="mt-1.5 grid grid-cols-2 gap-1.5">
        <VariableNumberField
          v-for="{ commit, icon, prop, testId, update } in fields"
          :key="prop"
          :data-test-id="testId"
          :min="0"
          :model-value="Math.round(ctx.node[prop])"
          :node-id="ctx.node.id"
          :binding-path="prop"
          @update:model-value="update"
          @commit="commit"
          @cancel="ctx.cancelPreview"
        >
          <template #icon><component :is="icon" class="size-3.5" /></template>
        </VariableNumberField>
      </div>
    </div>
    <IconButton
      size="xs"
      class="mt-2 -mr-[5px]"
      :label="panels.individualPadding"
      :active="ctx.showIndividualPadding"
      @click="ctx.toggleIndividualPadding"
    >
      <icon-hugeicons-scan class="size-3.5" />
    </IconButton>
  </div>
</template>
