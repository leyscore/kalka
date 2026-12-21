<script setup lang="ts">
import { tv } from 'tailwind-variants'
import { computed } from 'vue'

import AppPicker, { type AppPickerItem } from '@/components/ui/select/AppPicker.vue'
import theme from '@/theme/select/app'

/** Looks like a select, but its choices open in the searchable picker, for long lists. */
defineOptions({ inheritAttrs: false })
const { closeLabel, emptyLabel, items, label, placeholder, searchPlaceholder } = defineProps<{
  label: string
  items: AppPickerItem[]
  searchPlaceholder: string
  emptyLabel: string
  closeLabel: string
  /** Shown when the value matches no item, such as for a mixed selection. */
  placeholder?: string
}>()
const value = defineModel<string>({ required: true })
defineSlots<{
  leading?(props: { item: AppPickerItem }): unknown
  /** Under the list, such as a button that creates an item. */
  footer?(props: { close: () => void }): unknown
}>()

const field = tv(theme)()
const shownLabel = computed(
  () => items.find((item) => item.value === value.value)?.label ?? placeholder ?? value.value
)
</script>

<template>
  <AppPicker
    :heading="label"
    :items="items"
    :selected="value"
    density="compact"
    :search-placeholder="searchPlaceholder"
    :empty-label="emptyLabel"
    :close-label="closeLabel"
    @select="value = $event"
  >
    <template #trigger>
      <button
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        v-bind="$attrs"
        :aria-label="label"
        :class="field.trigger()"
      >
        <span :class="field.value()">{{ shownLabel }}</span>
        <icon-hugeicons-chevron-down class="ml-1 size-3 shrink-0 text-muted" />
      </button>
    </template>
    <template v-if="$slots.leading" #leading="{ item }">
      <slot name="leading" :item="item" />
    </template>
    <template v-if="$slots.footer" #footer="{ close }">
      <slot name="footer" :close="close" />
    </template>
  </AppPicker>
</template>
