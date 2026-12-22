<script setup lang="ts">
import { computed, ref, watch } from 'vue'

import { usePanelMessages } from '@kalka/vue'
import type { SlotDefinitionControl, SlotInstanceOption } from '@kalka/vue'

import DraftField from '@/components/properties/fields/DraftField.vue'
import SettingsFlyout from '@/components/properties/panel/SettingsFlyout.vue'
import AppButton from '@/components/ui/button/AppButton.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import AppTextarea from '@/components/ui/input/AppTextarea.vue'
import PanelFieldGroup from '@/components/ui/panel/PanelFieldGroup.vue'
import AppSwitch from '@/components/ui/toggle/AppSwitch.vue'

import SlotComponentPicker from './SlotComponentPicker.vue'

type Limits = Pick<SlotDefinitionControl, 'minChildren' | 'maxChildren'>

/** What a slot is for, how many layers it takes, and which components suit it. */
const { options, slot } = defineProps<{
  slot: SlotDefinitionControl
  /** Every component that could be preferred. */
  options: SlotInstanceOption[]
}>()
const emit = defineEmits<{
  describe: [text: string]
  limit: [limits: Limits]
  prefer: [componentId: string, preferred: boolean]
  /** Whether the slot takes nothing but its preferred components. */
  restrict: [only: boolean]
}>()
defineSlots<{ thumbnail?(props: { id: string }): unknown }>()
const panels = usePanelMessages()

const LIMITS = [
  { key: 'minChildren', label: 'slotMinimum', property: 'slot-minimum' },
  { key: 'maxChildren', label: 'slotMaximum', property: 'slot-maximum' }
] as const

const others = computed(() => [{ options: options.filter((option) => !option.preferred) }])

const text = ref('')
watch(
  () => slot,
  () => {
    text.value = slot.description
  },
  { immediate: true }
)
function leaveDescription() {
  text.value = text.value.trim()
  if (text.value !== slot.description) emit('describe', text.value)
}

/** A blank field, or one that is no number of layers, sets no limit. */
function acceptLimit(key: keyof Limits, entry: string) {
  const count = entry.trim() ? Math.floor(Number(entry)) : Number.NaN
  const limit = count >= 0 && Number.isFinite(count) ? count : undefined
  if (limit === slot[key]) return false
  const { maxChildren, minChildren } = slot
  emit('limit', { minChildren, maxChildren, [key]: limit })
  return true
}
</script>

<template>
  <SettingsFlyout :heading="slot.name" :label="panels.slotSettings" persistent>
    <template #trigger>
      <IconButton data-property="slot-settings" :label="panels.slotSettings">
        <icon-hugeicons-sliders-horizontal class="size-3.5" />
      </IconButton>
    </template>
    <template #icon><icon-hugeicons-square-dashed class="size-3.5 text-slot" /></template>
    <div class="flex flex-col gap-3 p-3">
      <PanelFieldGroup :label="panels.slotDescription">
        <AppTextarea
          v-model="text"
          :aria-label="panels.slotDescription"
          :rows="2"
          @blur="leaveDescription"
        />
      </PanelFieldGroup>
      <div class="grid grid-cols-2 gap-2">
        <PanelFieldGroup
          v-for="{ key, label, property } in LIMITS"
          :key="key"
          :label="panels[label]"
        >
          <DraftField
            type="number"
            :accept="(entry) => acceptLimit(key, entry)"
            :data-property="property"
            :label="panels[label]"
            :min="0"
            :placeholder="panels.slotNoLimit"
            :value="String(slot[key] ?? '')"
          />
        </PanelFieldGroup>
      </div>
      <PanelFieldGroup :label="panels.preferredInstances">
        <ul class="flex flex-col gap-0.5">
          <li
            v-for="{ id, name } in slot.preferred"
            :key="id"
            class="flex h-7 items-center gap-1.5 rounded px-1 text-xs text-surface hover:bg-hover"
          >
            <icon-hugeicons-diamond class="size-3.5 shrink-0 text-component" />
            <span class="min-w-0 flex-1 truncate">{{ name }}</span>
            <IconButton :label="panels.removePreferredInstance" @click="emit('prefer', id, false)">
              <icon-hugeicons-minus class="size-3.5" />
            </IconButton>
          </li>
        </ul>
        <SlotComponentPicker
          :groups="others"
          :heading="panels.addPreferredInstances"
          @pick="(id) => emit('prefer', id, true)"
        >
          <template #trigger>
            <AppButton class="self-start" data-property="slot-add-preferred" variant="soft">
              <icon-hugeicons-plus class="size-3.5" />
              {{ panels.addPreferredInstances }}
            </AppButton>
          </template>
          <template v-if="$slots.thumbnail" #thumbnail="{ id }">
            <slot name="thumbnail" :id="id" />
          </template>
        </SlotComponentPicker>
      </PanelFieldGroup>
      <label class="flex items-center justify-between gap-2 text-xs text-surface">
        {{ panels.slotPreferredOnly }}
        <AppSwitch
          :label="panels.slotPreferredOnly"
          :model-value="slot.preferredOnly"
          @update:model-value="(only) => emit('restrict', only)"
        />
      </label>
    </div>
  </SettingsFlyout>
</template>
