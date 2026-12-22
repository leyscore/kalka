<script setup lang="ts">
import { computed } from 'vue'

import { useI18n } from '@kalka/vue'

import type { StorageDocument } from '@/app/integrations/storage'
import { openSettings } from '@/app/settings/open'
import { openStorageDocumentInNewTab } from '@/app/tabs'
import DocumentEntry from '@/components/home/document/DocumentEntry.vue'
import AppButton from '@/components/ui/button/AppButton.vue'
import AppAlert from '@/components/ui/feedback/AppAlert.vue'
import { filesLayout, filesNote } from '@/theme/home/start'

import { useFileList } from './useFileList'
import type { StorageFiles } from './useStorageFiles'

/** The storage workspace's documents, or why there are none to show. */
const { view, query, storageFiles } = defineProps<{
  view: 'grid' | 'list'
  query: string
  storageFiles: StorageFiles
}>()

const { files, storage, settings, common } = useI18n()
const { search, matches, dateOf, attempt, problem } = useFileList(() => query)

const PLACEHOLDER_CARDS = 4
const {
  documents,
  loading,
  configured,
  problem: loadProblem,
  previewURL,
  previewDirective: vPicture,
  refresh
} = storageFiles
const shown = computed(() => documents.value.filter(({ name }) => matches(name)))

/** What stands in the list's place, the first that holds; files show whatever else is wrong. */
const state = computed(() => {
  if (shown.value.length > 0) return 'files'
  if (search.value) return 'nothing-found'
  if (loading.value) return 'loading'
  if (loadProblem.value) return 'failed'
  return configured.value ? 'empty' : 'not-configured'
})

function open(document: StorageDocument): void {
  void attempt(() => openStorageDocumentInNewTab(document))
}
</script>

<template>
  <AppAlert v-if="problem" tone="error" :heading="problem" />

  <div v-if="state === 'files' && view === 'grid'" :class="filesLayout({ view })">
    <DocumentEntry
      v-for="document in shown"
      :key="document.id"
      v-picture="document.id"
      :name="document.name"
      :metadata="dateOf(document.updatedAt)"
      :previewURL="previewURL(document.id)"
      @open="open(document)"
    />
  </div>
  <!-- A row has no picture, so none is read for it. -->
  <div v-else-if="state === 'files'" :class="filesLayout({ view })">
    <DocumentEntry
      v-for="document in shown"
      :key="document.id"
      view="list"
      :name="document.name"
      :metadata="dateOf(document.updatedAt)"
      @open="open(document)"
    />
  </div>

  <p v-else-if="state === 'nothing-found'" :class="filesNote({ kind: 'nothing' })">
    {{ files.noMatchingFiles({ query: query.trim() }) }}
  </p>

  <div
    v-else-if="state === 'loading'"
    :class="filesLayout({ view: 'grid' })"
    :aria-label="storage.loadingWorkspace"
  >
    <div
      v-for="card in PLACEHOLDER_CARDS"
      :key="card"
      class="min-w-0 animate-pulse motion-reduce:animate-none"
    >
      <div class="h-3 w-2/3 rounded bg-card" />
      <div class="mt-2 aspect-[16/10] rounded-sm bg-card" />
    </div>
  </div>

  <div
    v-else-if="state === 'failed'"
    role="alert"
    class="rounded-xl border border-error-border px-4 py-6 text-center"
  >
    <p class="text-xs text-error">{{ loadProblem }}</p>
    <AppButton class="mt-3" variant="outline" @click="refresh">{{ common.refresh }}</AppButton>
  </div>

  <div v-else-if="state === 'not-configured'" :class="filesNote({ kind: 'setup' })">
    <p>{{ storage.notConfigured }}</p>
    <AppButton variant="outline" @click="openSettings('storage')">{{ settings.title }}</AppButton>
  </div>

  <div v-else :class="filesNote({ kind: 'place' })">{{ storage.emptyStorageWorkspace }}</div>
</template>
