<script setup lang="ts">
import { computed } from 'vue'

import type { ComponentPropertyType } from '@kalka/scene-graph'
import { useI18n } from '@kalka/vue'

import DraftField from '@/components/properties/fields/DraftField.vue'
import SettingsFlyout from '@/components/properties/panel/SettingsFlyout.vue'
import AppButton from '@/components/ui/button/AppButton.vue'
import PanelFieldGroup from '@/components/ui/panel/PanelFieldGroup.vue'

import PropertyTypeIcon from './PropertyTypeIcon.vue'

/**
 * One property in a main component's list: a line that names it and sums up its default, and
 * opens the card where it is renamed, set up and deleted.
 */
const { disabled, kind, name, summary } = defineProps<{
  name: string
  kind: ComponentPropertyType
  /** The default as people read it: a component's name, the values of a variant. */
  summary: string
  disabled?: boolean
}>()
const emit = defineEmits<{ rename: [name: string]; remove: [] }>()
defineSlots<{ default(): unknown }>()

const { panels } = useI18n()
const shown = computed(() => {
  if (kind !== 'BOOLEAN') return summary
  return panels.value[summary === 'true' ? 'propertyOn' : 'propertyOff']
})

function rename(entry: string) {
  const next = entry.trim()
  if (!next || next === name) return false
  emit('rename', next)
  return true
}
</script>

<template>
  <SettingsFlyout :heading="name" persistent>
    <template #trigger>
      <button
        type="button"
        :data-property-row="name"
        class="flex h-7 w-full min-w-0 items-center gap-1.5 rounded px-1.5 text-left text-xs hover:bg-hover data-[state=open]:bg-hover"
      >
        <PropertyTypeIcon :kind="kind" />
        <span class="shrink-0 truncate text-surface">{{ name }}</span>
        <span class="min-w-0 truncate text-muted">· {{ shown }}</span>
      </button>
    </template>
    <template #icon><PropertyTypeIcon :kind="kind" /></template>
    <div class="flex flex-col gap-3 p-3">
      <PanelFieldGroup :label="panels.componentPropertyName">
        <DraftField
          :value="name"
          :label="panels.componentPropertyName"
          :disabled="disabled"
          :accept="rename"
        />
      </PanelFieldGroup>
      <slot />
    </div>
    <template #footer>
      <AppButton
        variant="ghost"
        size="xs"
        class="text-issue-error"
        :disabled="disabled"
        @click="emit('remove')"
      >
        <icon-hugeicons-delete-02 class="size-3.5" />
        {{ panels.deleteComponentProperty }}
      </AppButton>
    </template>
  </SettingsFlyout>
</template>
