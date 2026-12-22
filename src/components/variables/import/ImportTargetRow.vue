<script setup lang="ts">
import AppSelect from '@/components/ui/select/AppSelect.vue'

/** Something read from the files, an arrow, and the select for where in the document it goes. */
const target = defineModel<string>({ required: true })
const {
  name,
  label,
  options,
  nested = false
} = defineProps<{
  name: string
  /** Names the select, which the row alone would leave ambiguous. */
  label: string
  options: { value: string; label: string }[]
  /** A mode, under the collection it is part of. */
  nested?: boolean
}>()
</script>

<template>
  <div
    class="grid grid-cols-[minmax(0,1fr)_auto_10rem] items-center gap-2 py-1 pr-3"
    :class="nested ? 'pl-6' : 'pl-3'"
  >
    <span class="truncate" :class="nested ? 'text-muted' : 'font-medium text-surface'">
      {{ name }}
    </span>
    <icon-hugeicons-arrow-right-01 class="size-3 text-muted" aria-hidden="true" />
    <AppSelect v-model="target" :options="options" :label="label" />
  </div>
</template>
