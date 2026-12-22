<script setup lang="ts">
import { computed } from 'vue'

import { useI18n } from '@kalka/vue'

import AppButton from '@/components/ui/button/AppButton.vue'
import AppPickerField from '@/components/ui/select/AppPickerField.vue'

/**
 * Links a row to one of the component's properties or slots. The list ends with an action that
 * creates one; a component that has none to offer gets that action alone.
 */
const {
  createLabel,
  emptyLabel,
  label,
  missing = false,
  options,
  placeholder,
  propertyId
} = defineProps<{
  label: string
  options: { id: string; name: string }[]
  propertyId: string | null
  createLabel: string
  emptyLabel: string
  placeholder: string
  /** The control cannot work without this link. */
  missing?: boolean
}>()
const emit = defineEmits<{ bind: [propertyId: string]; create: [] }>()
defineOptions({ inheritAttrs: false })
const { common, panels } = useI18n()

const items = computed(() => options.map(({ id, name }) => ({ label: name, value: id })))

function createFromList(close: () => void) {
  close()
  emit('create')
}
</script>

<template>
  <button
    v-if="items.length === 0"
    type="button"
    v-bind="$attrs"
    :data-missing="missing || undefined"
    class="flex h-6 w-full items-center gap-1.5 rounded border border-dashed border-border px-2 text-xs text-muted outline-none hover:border-accent hover:text-surface focus-visible:border-panel-focus data-[missing]:border-issue-warning/60"
    @click="emit('create')"
  >
    <icon-hugeicons-plus class="size-3 shrink-0" />
    <span class="min-w-0 truncate">{{ createLabel }}</span>
  </button>
  <AppPickerField
    v-else
    v-bind="$attrs"
    :close-label="common.close"
    :data-missing="missing || undefined"
    :empty-label="emptyLabel"
    :items="items"
    :label="label"
    :model-value="propertyId ?? ''"
    :placeholder="placeholder"
    :search-placeholder="panels.searchComponentProperties"
    @update:model-value="(id) => emit('bind', id)"
  >
    <template #footer="{ close }">
      <AppButton
        class="w-full justify-start"
        data-slot="action"
        size="xs"
        @click="createFromList(close)"
      >
        <template #leading><icon-hugeicons-plus class="size-3" /></template>
        {{ createLabel }}
      </AppButton>
    </template>
  </AppPickerField>
</template>
