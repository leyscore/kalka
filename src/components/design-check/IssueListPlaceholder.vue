<script setup lang="ts">
import { computed, type Component } from 'vue'
import IconAllClear from '~icons/hugeicons/circle-check'
import IconPointer from '~icons/hugeicons/cursor-02'
import IconFilter from '~icons/hugeicons/list-filter'

import { useDesignCheckMessages } from '@kalka/vue'

import type { LintListing, LintScope } from '@/app/editor/design-check/listing'
import { appPreferences } from '@/app/settings/preferences/store'
import AppButton from '@/components/ui/button/AppButton.vue'
import AppPlaceholder from '@/components/ui/feedback/AppPlaceholder.vue'

import { usePresetLabels } from './usePresetLabels'

type EmptyListing = Exclude<LintListing, 'checking' | 'issues'>

/** Stands where the issues would be, saying why there are none. */
const { listing, scope } = defineProps<{ listing: EmptyListing; scope: LintScope }>()
const emit = defineEmits<{ showAll: [] }>()

const messages = useDesignCheckMessages()
const presets = usePresetLabels()

const ICONS: Record<EmptyListing, Component> = {
  'nothing-selected': IconPointer,
  'filtered-out': IconFilter,
  clean: IconAllClear
}

const text = computed((): { label: string; description?: string } => {
  const t = messages.value
  if (listing === 'filtered-out') return { label: t.noFilteredIssues }
  if (listing === 'nothing-selected') {
    return { label: t.noSelection, description: t.noSelectionDescription }
  }
  const clean = { page: t.emptyPage, selection: t.emptySelection, document: t.emptyDocument }
  const preset = presets.value[appPreferences.value.designCheck.preset]
  return { label: clean[scope], description: t.emptyDescription({ preset }) }
})
</script>

<template>
  <AppPlaceholder
    data-test-id="design-check-empty"
    :label="text.label"
    :description="text.description"
    :fill="false"
    :ui="{ root: 'pt-10' }"
  >
    <template #icon>
      <component :is="ICONS[listing]" :class="['size-4', listing === 'clean' && 'text-success']" />
    </template>
    <template v-if="listing === 'filtered-out'" #action>
      <AppButton color="primary" size="xs" @click="emit('showAll')">
        {{ messages.clearFilters }}
      </AppButton>
    </template>
  </AppPlaceholder>
</template>
