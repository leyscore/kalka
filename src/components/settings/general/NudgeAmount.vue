<script setup lang="ts">
import { useSettingsMessages } from '@kalka/vue'

import {
  appPreferences,
  updateEditingPreferences,
  type NudgePreferences
} from '@/app/settings/preferences/store'
import AppInput from '@/components/ui/input/AppInput.vue'
import { settingsLine } from '@/theme/settings/layout'

/** How far the arrow keys move a layer, and how far with Shift held. */
const messages = useSettingsMessages()
const line = settingsLine({ kind: 'switch' })
const LARGEST = 1000

/** What is typed counts once it is a usable distance; the field may hold less on the way there. */
function keep(step: keyof NudgePreferences, typed: string | number): void {
  const amount = Number(typed)
  if (!(amount > 0 && amount <= LARGEST)) return
  updateEditingPreferences({ nudge: { ...appPreferences.value.editing.nudge, [step]: amount } })
}
</script>

<template>
  <div :class="line.root()" data-test-id="settings-nudge-amount">
    <span>
      <span :class="line.title()">{{ messages.nudgeAmount }}</span>
      <span :class="line.description()">{{ messages.nudgeAmountDescription }}</span>
    </span>
    <span class="flex shrink-0 items-center gap-2">
      <AppInput
        v-for="step in ['small', 'large'] as const"
        :key="step"
        :model-value="appPreferences.editing.nudge[step]"
        type="number"
        :min="0.01"
        :step="1"
        :aria-label="step === 'small' ? messages.smallNudge : messages.bigNudge"
        class="w-16"
        :data-test-id="`settings-nudge-${step}`"
        @update:model-value="keep(step, $event)"
      />
    </span>
  </div>
</template>
