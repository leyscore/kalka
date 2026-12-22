<script setup lang="ts">
import { computed } from 'vue'

import { useI18n } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import { publishLibraryDialogOpen as open, useLibraryService } from '@/app/libraries'
import LibraryChangeList from '@/components/libraries/publish/LibraryChangeList.vue'
import { usePublishLibrary } from '@/components/libraries/publish/usePublishLibrary'
import AppButton from '@/components/ui/button/AppButton.vue'
import { AppDialogFooter, AppDialogHeader, AppDialogRoot } from '@/components/ui/dialog'
import AppInput from '@/components/ui/input/AppInput.vue'
import AppTextarea from '@/components/ui/input/AppTextarea.vue'

/** Publishes the open document's components as a library, or the changes since last time. */
const service = useLibraryService()
const form = usePublishLibrary(open, useEditorStore(), service)
const { libraryId, name, description, query, error, publication } = form
const { changes, visible, selected, allSelected, loading, publishing } = form

const { panels } = useI18n()
const field = 'flex flex-col gap-1.5 text-xs text-muted'
const cannotPublish = computed(() => loading.value || publishing.value || selected.value.size === 0)
// Read at render, not cached: the source a person picked is not reactive.
const destination = () =>
  service.catalogSource === 'local' ? panels.value.localLibraries : panels.value.storageLibraries
</script>

<template>
  <AppDialogRoot v-model:open="open" height="tall" size="md">
    <AppDialogHeader :heading="panels.publishLibrary" :description="panels.publishLibraryHelp" />
    <form class="flex min-h-0 flex-1 flex-col gap-3 px-4 py-4" @submit.prevent="form.publish">
      <div class="grid grid-cols-2 gap-3">
        <label :class="field">
          {{ panels.libraryId }}
          <AppInput v-model="libraryId" :disabled="publication !== null" required />
        </label>
        <label :class="field">
          {{ panels.libraryName }}
          <AppInput v-model="name" required />
        </label>
      </div>
      <AppInput v-model="query" :placeholder="panels.searchLibraryChanges" type="search" />
      <label :class="field">
        {{ panels.revisionDescription }}
        <AppTextarea v-model="description" :rows="2" />
      </label>
      <p class="flex justify-between rounded-lg border border-hairline bg-group px-3 py-2 text-xs">
        <span class="text-muted">{{ panels.libraryDestination }}</span>
        <span>{{ destination() }}</span>
      </p>
      <LibraryChangeList
        :shown="visible"
        :total="changes.length"
        :selected="selected"
        :all-selected="allSelected"
        :loading="loading"
        @select="(key, value) => form.select([key], value)"
        @select-all="form.selectVisible"
      />
      <p v-if="error" class="text-xs text-error" role="alert">{{ error }}</p>
    </form>
    <AppDialogFooter>
      <AppButton size="md" @click="open = false">{{ panels.cancel }}</AppButton>
      <AppButton
        :disabled="cannotPublish"
        color="primary"
        variant="solid"
        size="md"
        @click="form.publish"
      >
        {{ publishing ? panels.publishingLibrary : panels.publishLibrary }}
      </AppButton>
    </AppDialogFooter>
  </AppDialogRoot>
</template>
