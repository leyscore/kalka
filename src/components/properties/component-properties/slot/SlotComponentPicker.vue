<script setup lang="ts">
import { computed } from 'vue'

import { useI18n, type SlotInstanceOption } from '@kalka/vue'

import AppPicker, { type AppPickerItem } from '@/components/ui/select/AppPicker.vue'

/** A searchable list of components, each with where it comes from. */
const { groups, heading } = defineProps<{
  heading: string
  groups: { heading?: string; options: SlotInstanceOption[] }[]
}>()
const emit = defineEmits<{ pick: [id: string] }>()
defineSlots<{ trigger(): unknown; thumbnail?(props: { id: string }): unknown }>()
const { common, panels } = useI18n()

const items = computed(() =>
  groups.flatMap((group) =>
    group.options.map(({ id, name, source }): AppPickerItem => ({
      value: id,
      label: name,
      description: source,
      group: group.heading
    }))
  )
)
</script>

<template>
  <AppPicker
    :close-label="common.close"
    :empty-label="panels.noInstancesFound"
    :heading="heading"
    :items="items"
    :search-placeholder="panels.searchInstances"
    @select="(id) => emit('pick', id)"
  >
    <template #trigger><slot name="trigger" /></template>
    <template #leading="{ item: { value } }">
      <slot name="thumbnail" :id="value"><icon-hugeicons-component class="size-3.5" /></slot>
    </template>
  </AppPicker>
</template>
