<script setup lang="ts">
import { tv } from 'tailwind-variants'
import { computed, type VNode } from 'vue'

import theme from '@/theme/select/app'

import AppPicker from './AppPicker.vue'
import type { AppPickerItem, PickerItemSlots, PickerWording } from './options'

/** Looks like a select, but its choices open in the searchable picker, for long lists. */
defineOptions({ inheritAttrs: false })
const { items, placeholder } = defineProps<
  PickerWording & {
    /** Names the field, and titles its open list. */
    label: string
    /** Shown when the value matches no item, such as for a mixed selection. */
    placeholder?: string
    items: AppPickerItem[]
  }
>()
const slots = defineSlots<
  PickerItemSlots & {
    /** Under the list, such as a button that creates an item. */
    footer?(props: { close: () => void }): VNode[]
  }
>()
const chosen = defineModel<string>({ required: true })

const field = tv(theme)()
const shownLabel = computed(
  () => items.find((item) => item.value === chosen.value)?.label ?? placeholder ?? chosen.value
)
</script>

<template>
  <AppPicker
    v-bind="{ items, searchPlaceholder, emptyLabel, closeLabel }"
    density="compact"
    :heading="label"
    :selected="chosen"
    @select="chosen = $event"
  >
    <template #trigger>
      <button
        type="button"
        v-bind="$attrs"
        role="combobox"
        aria-haspopup="listbox"
        :aria-label="label"
        :class="field.trigger()"
      >
        <span :class="field.value()">{{ shownLabel }}</span>
        <icon-hugeicons-chevron-down class="ml-1 size-3 shrink-0 text-muted" />
      </button>
    </template>
    <template v-if="slots.footer" #footer="{ close }">
      <slot name="footer" :close="close" />
    </template>
    <template v-if="slots.leading" #leading="{ item }">
      <slot name="leading" :item="item" />
    </template>
  </AppPicker>
</template>
