<script setup lang="ts">
import { ref } from 'vue'

import { useVariableMessages } from '@kalka/vue'

import IconButton from '@/components/ui/button/IconButton.vue'
import PanelSection from '@/components/ui/panel/PanelSection.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'
import SegmentedControl from '@/components/ui/select/SegmentedControl.vue'

import CreateThemeDialog from './CreateThemeDialog.vue'
import { useThemes } from './use'

/** Past this many choices a switch no longer fits the panel and becomes a list. */
const SEGMENTS_MAX = 4

const variables = useVariableMessages()
const { rows, available, fileScope, setTheme } = useThemes(() => variables.value.themeAuto)
const creating = ref(false)
</script>

<template>
  <PanelSection
    v-if="available"
    :label="variables.theme"
    :empty="rows.length === 0"
    data-test-id="theme-section"
  >
    <template #actions>
      <IconButton
        :label="variables.createTheme"
        data-test-id="theme-create"
        @click="creating = true"
      >
        <icon-hugeicons-plus class="size-3.5" />
      </IconButton>
    </template>

    <div v-if="rows.length > 0" class="flex flex-col gap-1.5">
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
