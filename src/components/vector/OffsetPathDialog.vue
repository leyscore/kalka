<script setup lang="ts">
import { computed, ref } from 'vue'

import type { OffsetPathJoin } from '@kalka/core/canvas'
import { useI18n } from '@kalka/vue'

import { offsetPathOpen, offsetPathPreview } from '@/app/editor/vector/offset-dialog'
import { useCommandDialog } from '@/app/editor/vector/use-command-dialog'
import AppButton from '@/components/ui/button/AppButton.vue'
import {
  AppDialogBody,
  AppDialogFooter,
  AppDialogHeader,
  AppDialogRoot
} from '@/components/ui/dialog'
import AppInput from '@/components/ui/input/AppInput.vue'
import SegmentedControl from '@/components/ui/select/SegmentedControl.vue'

const DEFAULT_DISTANCE = 10

const { menu, common } = useI18n()
const joins = computed<Array<{ value: OffsetPathJoin; label: string }>>(() => [
  { value: 'MITER', label: menu.value.offsetPathJoinMiter },
  { value: 'ROUND', label: menu.value.offsetPathJoinRound },
  { value: 'BEVEL', label: menu.value.offsetPathJoinBevel }
])

const distance = ref<string | number>(DEFAULT_DISTANCE)
/** The corners last chosen, which the next path starts with. */
const corners = ref<string>('MITER')

const { canApply, apply } = useCommandDialog({
  isOpen: offsetPathOpen,
  preview: offsetPathPreview,
  options: () => ({
    offset: Number(distance.value),
    join: joins.value.find(({ value }) => value === corners.value)?.value ?? 'MITER'
  }),
  isValid: ({ offset }) => Number.isFinite(offset) && offset !== 0,
  reset: () => {
    distance.value = DEFAULT_DISTANCE
  }
})
</script>

<template>
  <AppDialogRoot v-model:open="offsetPathOpen" size="sm">
    <AppDialogHeader :heading="menu.offsetPathHeading" :close-label="common.close" />
    <AppDialogBody>
      <div class="flex flex-col gap-3 text-xs text-muted">
        <label class="flex items-center gap-3">
          <span class="w-20 shrink-0">{{ menu.offsetPathDistance }}</span>
          <AppInput
            v-model="distance"
            type="number"
            autofocus
            data-test-id="offset-path-distance"
            :aria-label="menu.offsetPathDistance"
            :step="1"
            @enter="apply"
          />
        </label>
        <div class="flex items-center gap-3">
          <span class="w-20 shrink-0">{{ menu.offsetPathCorners }}</span>
          <SegmentedControl v-model="corners" :options="joins" :label="menu.offsetPathCorners" />
        </div>
      </div>
    </AppDialogBody>
    <AppDialogFooter>
      <AppButton size="md" @click="offsetPathOpen = false">{{ common.cancel }}</AppButton>
      <AppButton
        data-test-id="offset-path-apply"
        size="md"
        color="primary"
        variant="solid"
        :disabled="!canApply"
        @click="apply"
      >
        {{ common.apply }}
      </AppButton>
    </AppDialogFooter>
  </AppDialogRoot>
</template>
