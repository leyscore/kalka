<script setup lang="ts">
import { useLocalStorage } from '@vueuse/core'
import { computed, ref, useTemplateRef } from 'vue'

import { useI18n, useViewportKind } from '@kalka/vue'

import { serverAccount, serverSessionExpired } from '@/app/collab/server/account'
import { homeFilesTab } from '@/app/home/files-tab'
import { clearRecentFiles, recentFiles } from '@/app/recent-files'
import { openSettings } from '@/app/settings/open'
import { aiHidden } from '@/app/settings/preferences/store'
import HomeSearchField from '@/components/home/search/HomeSearchField.vue'
import HomeServerDocuments from '@/components/home/server/HomeServerDocuments.vue'
import HomeServerNotifications from '@/components/home/server/HomeServerNotifications.vue'
import HomeServerTrash from '@/components/home/server/HomeServerTrash.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import SegmentedControl from '@/components/ui/select/SegmentedControl.vue'
import { filesHeading, storageChip } from '@/theme/home/start'

import HomeRecentFiles from './HomeRecentFiles.vue'
import HomeStorageFiles from './HomeStorageFiles.vue'
import { useStorageFiles } from './useStorageFiles'

/**
 * The files on Home and on the lists of files, under a title with the search and the view. Home
 * shows the recent files from every place. A list shows one place in full: the files opened from
 * this computer, the storage workspace the team shares, or the signed-in Kalka server.
 */
const { place } = defineProps<{ place: 'home' | 'files' }>()

const { panels, storage, files, common, settings, collaboration } = useI18n()
const { isMobile } = useViewportKind()
const view = useLocalStorage<'grid' | 'list'>('kalka:home-files-view', 'grid')
const query = ref('')

const list = computed(() => (place === 'home' ? 'recent' : homeFilesTab.value))
const heading = computed(() => {
  if (place === 'home') return files.value.recentTab
  return {
    recent: files.value.localFiles,
    storage: storage.value.tab,
    server: serverAccount.value?.serverName ?? collaboration.value.serverTab,
    trash: files.value.trashPlace
  }[list.value]
})

const storageFiles = useStorageFiles()
const { configured: storageConfigured, place: storagePlace } = storageFiles
const serverFiles = useTemplateRef<{ refresh: () => Promise<void> }>('serverFiles')

/** The lists read from elsewhere, each with its Refresh and the section of Settings it has. */
const source = computed(() => {
  if (list.value === 'storage')
    return { settings: 'storage', refresh: storageFiles.refresh } as const
  if (list.value === 'server')
    return { settings: 'server', refresh: () => serverFiles.value?.refresh() } as const
  return null
})
const clearable = computed(() =>
  recentFiles.value.some(({ kind }) => place === 'home' || kind === 'local')
)
const ACTION = 'size-10 sm:size-8'
</script>

<template>
  <section id="home-files" class="flex scroll-mt-14 flex-col gap-5">
    <div class="flex flex-wrap items-center gap-x-2.5 gap-y-3">
      <div class="flex min-w-0 flex-1 items-baseline gap-[22px]">
        <h2
          id="home-files-heading"
          data-test-id="home-files-heading"
          :class="filesHeading({ place })"
        >
          {{ heading }}
        </h2>
        <span v-if="list === 'storage' && storageConfigured" :class="storageChip">
          <span class="size-[7px] shrink-0 rounded-full bg-success" aria-hidden="true" />
          <span class="truncate">{{ storagePlace.label }}</span>
          <span v-if="storagePlace.bucket" class="truncate font-mono text-surface">
            {{ storagePlace.bucket }}
          </span>
        </span>
      </div>
      <div v-if="list !== 'trash'" class="flex w-full items-center gap-1.5 sm:w-auto">
        <template v-if="source">
          <HomeServerNotifications
            v-if="list === 'server' && serverAccount && !serverSessionExpired"
          />
          <IconButton :class="ACTION" :label="common.refresh" @click="source.refresh()">
            <icon-hugeicons-refresh-cw class="size-3.5" />
          </IconButton>
          <IconButton
            :class="ACTION"
            :label="settings.title"
            @click="openSettings(source.settings)"
          >
            <icon-hugeicons-settings-02 class="size-3.5" />
          </IconButton>
        </template>
        <IconButton
          v-else-if="clearable"
          data-test-id="recent-files-clear"
          :class="ACTION"
          :label="common.clear"
          @click="clearRecentFiles"
        >
          <icon-hugeicons-delete-02 class="size-3.5" />
        </IconButton>
        <SegmentedControl
          v-model="view"
          required
          :label="files.recentFiles"
          :size="isMobile ? 'touch' : 'md'"
          :options="[
            { value: 'grid', label: panels.gridView },
            { value: 'list', label: panels.listView }
          ]"
        >
          <template #option="{ option }">
            <icon-hugeicons-layout-grid v-if="option.value === 'grid'" class="size-3.5" />
            <icon-hugeicons-list v-else class="size-3.5" />
          </template>
        </SegmentedControl>
        <HomeSearchField
          v-model="query"
          :takes-focus="place === 'files' || aiHidden"
          class="min-w-0 flex-1 sm:w-[220px] sm:flex-none"
        />
      </div>
    </div>

    <div id="home-files-panel" aria-labelledby="home-files-heading" class="flex flex-col gap-3">
      <HomeServerTrash v-if="list === 'trash'" />
      <HomeServerDocuments
        v-else-if="list === 'server'"
        ref="serverFiles"
        :query="query"
        :view="view"
      />
      <HomeStorageFiles
        v-else-if="list === 'storage'"
        :query="query"
        :view="view"
        :storage-files="storageFiles"
      />
      <HomeRecentFiles
        v-else
        :place="place"
        :query="query"
        :view="view"
        :storage-files="storageFiles"
      />
    </div>
  </section>
</template>
