<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'

import { useI18n } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import { documentAssets, sharedAsset, shelveAssets, type Asset } from '@/app/editor/assets/catalog'
import { useLibraryService } from '@/app/libraries'
import { isTauri } from '@/app/tauri/env'
import AppShelf from '@/components/assets-panel/app-shelf/AppShelf.vue'
import AssetDetailsDialog from '@/components/assets-panel/AssetDetailsDialog.vue'
import AssetMenu from '@/components/assets-panel/AssetMenu.vue'
import AssetsToolbar from '@/components/assets-panel/AssetsToolbar.vue'
import AssetTile from '@/components/assets-panel/AssetTile.vue'
import { useAssetActions } from '@/components/assets-panel/useAssetActions'
import AppPlaceholder from '@/components/ui/feedback/AppPlaceholder.vue'
import type { AssetView } from '@/theme/assets/tile'

/** The components at hand, from this document and its libraries, to look up, drag or insert. */
const editor = useEditorStore()
const libraries = useLibraryService()
const { panels } = useI18n()
const { joiningId, insert, drag, toggleHidden, goToMain } = useAssetActions()

const query = ref('')
const view = ref<AssetView>('grid')

const own = computed(() => {
  // The graph is not reactive: its version tells when components may have changed.
  void editor.state.sceneVersion
  return documentAssets(editor, { id: editor.state.currentPageId, name: panels.value.page })
})
const assets = computed<Asset[]>(() => [
  ...own.value,
  ...libraries.enabledAssets.value.map(sharedAsset)
])
const shelves = computed(() => shelveAssets(assets.value, query.value))

/** Only the desktop app can run a project of the person's own. */
const canOpenApp = isTauri()

/** The dialog about one component. It keeps its component while it closes, to fade out whole. */
const dialog = reactive<{ about?: string; open: boolean }>({ open: false })
const detailed = computed(() => assets.value.find((asset) => asset.id === dialog.about))

function showDetails(asset: Asset) {
  Object.assign(dialog, { about: asset.id, open: true })
}

async function insertDetailed(asset: Asset) {
  await insert(asset)
  dialog.open = false
}

onMounted(() => libraries.refresh(editor))
</script>

<template>
  <section data-test-id="assets-panel" class="flex min-h-0 flex-1 flex-col overflow-hidden">
    <AssetsToolbar v-model:query="query" v-model:view="view" />

    <div class="scrollbar-thin flex min-h-0 flex-1 flex-col overflow-y-auto px-2 pb-2">
      <AppShelf v-if="canOpenApp" :query />

      <section v-for="shelf in shelves" :key="shelf.id" class="mb-3">
        <h2 class="mb-1 px-1 text-2xs text-muted">{{ shelf.name }}</h2>
        <div :class="view === 'grid' ? 'grid grid-cols-2 gap-2' : 'flex flex-col gap-0.5'">
          <AssetMenu
            v-for="asset in shelf.assets"
            :key="asset.id"
            :asset
            @go-to-main="asset.origin === 'document' && goToMain(asset)"
            @toggle-hidden="asset.origin === 'document' && toggleHidden(asset)"
            @details="showDetails(asset)"
          >
            <AssetTile
              :asset
              :view
              :joining="joiningId === asset.id"
              @open="showDetails(asset)"
              @insert="insert(asset)"
              @dragstart="drag($event, asset)"
            />
          </AssetMenu>
        </div>
      </section>

      <AppPlaceholder
        v-if="shelves.length === 0 && !canOpenApp"
        data-test-id="assets-empty"
        :label="panels.noLocalComponents"
        size="compact"
      >
        <template #icon><icon-hugeicons-component class="size-4" /></template>
      </AppPlaceholder>
    </div>

    <AssetDetailsDialog
      v-if="detailed"
      v-model:open="dialog.open"
      :asset="detailed"
      @insert="insertDetailed(detailed)"
    />
  </section>
</template>
