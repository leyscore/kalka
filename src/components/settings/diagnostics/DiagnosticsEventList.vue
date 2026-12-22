<script setup lang="ts">
import { computed } from 'vue'

import { useDiagnosticsMessages } from '@kalka/vue'

import { summarizeDiagnosticEvent, type DiagnosticCategory } from '@/app/diagnostics'
import { useRecentDiagnostics } from '@/app/diagnostics/settings/recent'
import SettingsGroup from '@/components/settings/layout/SettingsGroup.vue'
import AppButton from '@/components/ui/button/AppButton.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'
import SegmentedControl from '@/components/ui/select/SegmentedControl.vue'
import { eventList } from '@/theme/settings/diagnostics'

import DiagnosticsEvent from './DiagnosticsEvent.vue'

/** What Kalka recorded lately, to filter and read before sending a report. */
const emit = defineEmits<{ recorded: [] }>()
const messages = useDiagnosticsMessages()
const ui = eventList()

const recent = useRecentDiagnostics({
  summarize: (event) => summarizeDiagnosticEvent(event, messages.value),
  onRecorded: () => emit('recorded')
})
const { visible, total, hasMore, category } = recent

const onlyProblems = computed({
  get: () => recent.level.value,
  set: (choice: string) => {
    recent.level.value = choice === 'problems' ? choice : 'all'
  }
})
const levels = computed(() => [
  { value: 'all', label: messages.value.filterAll },
  { value: 'problems', label: messages.value.filterProblems }
])

const categoryNames = computed<Record<DiagnosticCategory, string>>(() => ({
  ai: messages.value.categoryAI,
  document: messages.value.categoryDocument,
  mcp: messages.value.categoryMCP,
  performance: messages.value.categoryPerformance,
  recovery: messages.value.categoryRecovery,
  renderer: messages.value.categoryRenderer,
  runtime: messages.value.categoryRuntime,
  storage: messages.value.categoryStorage,
  sync: messages.value.categorySync
}))
const categories = computed(() => [
  { value: 'all' as const, label: messages.value.allCategories },
  ...recent.categories.value.map((value) => ({ value, label: categoryNames.value[value] }))
])
</script>

<template>
  <div :class="ui.root()" data-slot="diagnostics-events">
    <div :class="ui.filters()">
      <SegmentedControl
        v-model="onlyProblems"
        size="sm"
        :label="messages.filterLevel"
        :options="levels"
      />
      <AppSelect
        v-model="category"
        :label="messages.filterCategory"
        :options="categories"
        :ui="{ trigger: 'w-40' }"
      />
    </div>
    <SettingsGroup v-if="visible.length">
      <DiagnosticsEvent v-for="event in visible" :key="event.id" :event="event" />
    </SettingsGroup>
    <p v-else :class="ui.empty()">{{ messages.noMatchingEvents }}</p>
    <div v-if="hasMore" :class="ui.footer()">
      <span>{{ messages.showingEvents({ shown: visible.length, total }) }}</span>
      <AppButton size="xs" @click="recent.showMore">{{ messages.showMore }}</AppButton>
    </div>
  </div>
</template>
