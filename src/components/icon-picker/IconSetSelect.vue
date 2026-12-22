<script setup lang="ts">
import { computed } from 'vue'

import type { IconCollection } from '@kalka/core/icons'
import { usePanelMessages } from '@kalka/vue'

import { formatNumber } from '@/app/i18n/number'
import AppCombobox from '@/components/ui/select/AppCombobox.vue'
import type { AppComboboxOption } from '@/components/ui/select/options'

/** Narrows the icon picker to one set, named by prefix; null is every set. */
const { sets, loading } = defineProps<{ sets: readonly IconCollection[]; loading: boolean }>()
const set = defineModel<string | null>({ required: true })

const panels = usePanelMessages()

/** The select cannot use an empty string as a value, and no icon set is called `*`. */
const EVERY_SET = '*'
const value = computed({
  get: () => set.value ?? EVERY_SET,
  set: (chosen: string) => {
    set.value = chosen === EVERY_SET ? null : chosen
  }
})

const options = computed(() => {
  const list: AppComboboxOption[] = [{ value: EVERY_SET, label: panels.value.allIconSets }]
  for (const { prefix, name, total, category } of sets) {
    const group = category ?? panels.value.otherIconSets
    list.push({ value: prefix, label: name, meta: formatNumber(total), group })
  }
  return list
})

const ui = {
  trigger: 'mr-1 h-5 w-auto max-w-28 shrink-0 border-0 bg-transparent px-1.5 hover:bg-hover',
  value: 'text-muted',
  content: 'w-64'
}
</script>

<template>
  <AppCombobox
    v-model="value"
    :options
    :label="panels.iconSet"
    :search-placeholder="panels.searchIconSets"
    :empty-label="loading ? panels.loadingIconSets : panels.noIconSetsFound"
    :result-limit="options.length"
    align="end"
    :ui
  >
    <template #option="{ option: { label, meta } }">
      <span class="min-w-0 flex-1 truncate">{{ label }}</span>
      <span class="shrink-0 text-muted tabular-nums">{{ meta }}</span>
    </template>
  </AppCombobox>
</template>
