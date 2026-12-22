<script setup lang="ts">
import { computed, watch } from 'vue'

import { useDocumentWorkspace, useI18n } from '@kalka/vue'

import { openServerDocumentById } from '@/app/collab/server/documents'
import { deleteDraft, openDraft, restoreDeletedDraft, type DraftDocument } from '@/app/home/drafts'
import { duplicateDraft, duplicateLocalFile } from '@/app/home/duplicate'
import {
  forgetRecentDocument,
  loadRecentFileThumbnail,
  recentFiles,
  type RecentDocument
} from '@/app/recent-files'
import { openFileFromPath } from '@/app/shell/menu/use'
import { toast } from '@/app/shell/ui'
import { openStorageDocumentInNewTab } from '@/app/tabs'
import DocumentEntry from '@/components/home/document/DocumentEntry.vue'
import FileActions from '@/components/home/files/FileActions.vue'
import HomeSampleTile from '@/components/home/learn/HomeSampleTile.vue'
import AppAlert from '@/components/ui/feedback/AppAlert.vue'
import { filesLayout, filesNote } from '@/theme/home/start'

import { useDrafts } from './useDrafts'
import { useFileList } from './useFileList'
import type { StorageFiles } from './useStorageFiles'

/**
 * The files opened here last. Home lists those of every place after the drafts, led by the last
 * one; `/files/recent` lists only the ones on this computer. With nothing opened yet, the sample
 * file stands in for them.
 */
const { place, view, query, storageFiles } = defineProps<{
  place: 'home' | 'files'
  view: 'grid' | 'list'
  query: string
  storageFiles: StorageFiles
}>()

const { files, commands } = useI18n()
const { search, matches, dateOf, attempt, problem } = useFileList(() => query)

const listed = computed(() =>
  place === 'home' ? recentFiles.value : recentFiles.value.filter(({ kind }) => kind === 'local')
)

function pictureOf(id: string): Promise<Uint8Array | null> {
  const recent = listed.value.find((candidate) => candidate.id === id)
  if (recent?.kind === 'local') return loadRecentFileThumbnail(recent.path)
  if (recent?.kind === 'storage') return storageFiles.readPicture(recent.documentId)
  return Promise.resolve(null)
}
/** Keeps the pictures of the files in step with the list, which shows without waiting for them. */
const {
  previewURL,
  previewDirective: vPicture,
  invalidate
} = useDocumentWorkspace<RecentDocument>({
  source: { refresh: () => Promise.resolve(listed.value), loadPreview: pictureOf },
  refreshOnFocus: false,
  refreshOnReconnect: false,
  previewConcurrency: 2
})
watch(listed, () => void invalidate())

const kept = place === 'home' ? useDrafts() : null
const drafts = computed(() => kept?.drafts.value ?? [])

const shownDrafts = computed(() => drafts.value.filter(({ name }) => matches(name)))
/** A file is found by its name, or by where it is. */
const shownRecents = computed(() =>
  listed.value.filter((recent) =>
    matches(`${recent.name}\n${recent.kind === 'local' ? recent.path : recent.documentId}`)
  )
)
const nothingFound = computed(() => shownDrafts.value.length + shownRecents.value.length === 0)
/** An empty list shows as the grid does, with the sample file. */
const layout = computed(() => (nothingFound.value ? 'grid' : view))
/** The last file opened takes a double cell, while nothing is being searched. */
const leadId = computed(() => (search.value ? null : listed.value.at(0)?.id))

async function openRecent(recent: RecentDocument): Promise<void> {
  const opened = await attempt(() => {
    if (recent.kind === 'local') return openFileFromPath(recent.path)
    const { documentId: id, name, updatedAt } = recent
    if (recent.kind === 'server') return openServerDocumentById(id, name, recent.serverURL)
    const current = storageFiles.documents.value.find((document) => document.id === id)
    return openStorageDocumentInNewTab(current ?? { id, name, updatedAt })
  })
  if (!opened) forgetRecentDocument(recent.id)
}

/** Figma's Duplicate on a file of this computer: a copy beside it, which then leads the list. */
function duplicateRecent(path: string): void {
  void attempt(async () => {
    if (!(await duplicateLocalFile(path))) toast.error(files.value.duplicateFolderUnsupported)
  })
}

async function openDraftDocument(draft: DraftDocument): Promise<void> {
  if (!(await attempt(() => openDraft(draft)))) void kept?.refresh()
}

/** Figma's Duplicate on a draft: a second draft, "<name> copy", listed with the others. */
async function duplicateDraftDocument(draft: DraftDocument): Promise<void> {
  if (await attempt(() => duplicateDraft(draft))) void kept?.refresh()
}

/**
 * Deletes a draft no tab has open, with an Undo in the toast that says so, as Figma lets a
 * deleted file come back.
 */
async function deleteDraftDocument(draft: DraftDocument): Promise<void> {
  await attempt(async () => {
    const deleted = await deleteDraft(draft)
    if (!deleted) return
    toast.info(files.value.draftDeleted({ name: draft.name }), {
      label: commands.value.undo,
      run: () => void restoreDeletedDraft(deleted).then(() => kept?.refresh())
    })
  })
  void kept?.refresh()
}
</script>

<template>
  <AppAlert v-if="problem" tone="error" :heading="problem" />
  <p v-if="search && nothingFound" :class="filesNote({ kind: 'nothing' })">
    {{ files.noMatchingFiles({ query: query.trim() }) }}
  </p>
  <template v-else>
    <AppAlert v-if="kept?.notice.value" tone="info" :heading="kept.notice.value" />
    <div :class="filesLayout({ view: layout })">
      <DocumentEntry
        v-for="draft in shownDrafts"
        :key="draft.id"
        data-test-id="home-draft"
        :view="layout"
        :name="draft.name"
        :badge="files.draftBadge"
        :metadata="dateOf(draft.updatedAt)"
        :previewURL="kept?.pictureURL(draft.id)"
        @open="openDraftDocument(draft)"
      >
        <!-- A draft a tab has open is deleted by closing that tab, so it offers Duplicate only. -->
        <template #actions>
          <FileActions
            :name="draft.name"
            :deletable="!draft.tabId"
            @duplicate="duplicateDraftDocument(draft)"
            @delete="deleteDraftDocument(draft)"
          />
        </template>
      </DocumentEntry>
      <template v-if="layout === 'grid'">
        <DocumentEntry
          v-for="recent in shownRecents"
          :key="recent.id"
          v-picture="recent.id"
          :name="recent.name"
          :metadata="dateOf(recent.updatedAt)"
          :previewURL="previewURL(recent.id)"
          :lead="recent.id === leadId"
          :class="recent.id === leadId ? 'sm:col-span-2 lg:row-span-2' : undefined"
          @open="openRecent(recent)"
        >
          <template v-if="recent.kind === 'local'" #actions>
            <FileActions :name="recent.name" @duplicate="duplicateRecent(recent.path)" />
          </template>
        </DocumentEntry>
        <HomeSampleTile v-if="!search" />
        <div v-if="!search && nothingFound" class="flex flex-col justify-center gap-1 px-1 sm:px-3">
          <p class="text-[13px] font-medium text-label">{{ files.noRecentFiles }}</p>
          <p class="text-xs text-muted">{{ files.noRecentFilesDescription }}</p>
        </div>
      </template>
      <!-- A row has no picture, so none is read for it. -->
      <template v-else>
        <DocumentEntry
          v-for="recent in shownRecents"
          :key="recent.id"
          view="list"
          :name="recent.name"
          :metadata="dateOf(recent.updatedAt)"
          @open="openRecent(recent)"
        >
          <template v-if="recent.kind === 'local'" #actions>
            <FileActions :name="recent.name" @duplicate="duplicateRecent(recent.path)" />
          </template>
        </DocumentEntry>
      </template>
    </div>
  </template>
</template>
