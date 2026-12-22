<script setup lang="ts">
import { computed, ref, watch } from 'vue'

import { useVariableMessages } from '@kalka/vue'

import IconButton from '@/components/ui/button/IconButton.vue'
import PanelSection from '@/components/ui/panel/PanelSection.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'
import SegmentedControl from '@/components/ui/select/SegmentedControl.vue'

import CreateThemeDialog from './CreateThemeDialog.vue'
import { AUTO_THEME, useThemes } from './use'

/** Past this many choices a switch no longer fits the panel and becomes a list. */
const SEGMENTS_MAX = 4

const variables = useVariableMessages()
const { rows, available, fileScope, frame, setTheme } = useThemes(() => variables.value.themeAuto)
const creating = ref(false)

/** A layer that takes the theme around it says so in one line, which opens its choices. */
const opened = ref(false)
watch(
  () => frame.value?.id,
  () => (opened.value = false)
)
const automatic = computed(
  () => rows.value.length > 0 && rows.value.every(({ value }) => value === AUTO_THEME)
)
const resting = computed(() => !fileScope.value && !opened.value && automatic.value)
/** Choices that were on screen stay there when an undo gives the layer back its surroundings. */
watch([() => frame.value?.id, automatic], ([id], [before, wasAutomatic]) => {
  if (id === before && !wasAutomatic) opened.value = true
})
</script>

<template>
  <PanelSection
    v-if="available"
    :label="variables.theme"
    :empty="rows.length === 0 || resting"
    data-test-id="theme-section"
  >
    <template #actions>
      <button
        v-if="resting"
        type="button"
        data-test-id="theme-open"
        class="shrink-0 cursor-pointer rounded-sm border-0 bg-transparent p-0 text-xs text-muted outline-none hover:text-surface focus-visible:ring-1 focus-visible:ring-panel-focus"
        @click="opened = true"
      >
        {{ variables.themeLikePage }}
      </button>
      <IconButton
        v-else
        :label="variables.createTheme"
        data-test-id="theme-create"
        @click="creating = true"
      >
        <icon-hugeicons-plus class="size-3.5" />
      </IconButton>
    </template>

    <div v-if="rows.length > 0 && !resting" class="flex flex-col gap-1.5">
      <div
        v-for="row in rows"
        :key="row.collection.id"
        class="flex flex-col gap-1"
        :data-theme-collection="row.collection.name"
      >
        <span v-if="rows.length > 1" class="truncate text-[11px] text-muted">
          {{ row.collection.name }}
        </span>
        <SegmentedControl
          v-if="row.options.length <= SEGMENTS_MAX"
          :model-value="row.value"
          :options="row.options"
          :label="variables.themeOf({ collection: row.collection.name })"
          @change="setTheme(row.collection.id, $event)"
        />
        <AppSelect
          v-else
          :model-value="row.value"
          :options="row.options"
          :label="variables.themeOf({ collection: row.collection.name })"
          @update:model-value="(value: string) => setTheme(row.collection.id, value)"
        />
      </div>
      <p class="text-[11px] text-muted">
        {{ fileScope ? variables.themeFileHint : variables.themeFrameHint }}
      </p>
    </div>

    <CreateThemeDialog v-model:open="creating" />
  </PanelSection>
</template>
