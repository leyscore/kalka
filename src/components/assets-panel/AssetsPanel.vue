<script setup lang="ts">
import { computed, onMounted, ref, shallowRef } from 'vue'

import { useI18n } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import { documentAssets, sharedAsset, shelveAssets, type Asset } from '@/app/editor/assets/catalog'
import { useLibraryService } from '@/app/libraries'
import AssetDetailsDialog from '@/components/assets-panel/AssetDetailsDialog.vue'
import AssetMenu from '@/components/assets-panel/AssetMenu.vue'
import AssetTile from '@/components/assets-panel/AssetTile.vue'
import LibrariesButton from '@/components/assets-panel/LibrariesButton.vue'
import { useAssetActions } from '@/components/assets-panel/useAssetActions'
import AppPlaceholder from '@/components/ui/feedback/AppPlaceholder.vue'
import AppInput from '@/components/ui/input/AppInput.vue'
import SegmentedControl from '@/components/ui/select/SegmentedControl.vue'
import type { AssetView } from '@/theme/assets/tile'

/** The components at hand, from this document and its libraries, to look up, drag or insert. */
const editor = useEditorStore()
const libraries = useLibraryService()
const { panels } = useI18n()
const { joiningId, insert, drag, toggleHidden, goToMain } = useAssetActions()

const query = ref('')
const view = ref<AssetView>('grid')
const views = computed(() => [
  { value: 'grid', label: panels.value.gridView },
  { value: 'list', label: panels.value.listView }
])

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

const detailsOpen = ref(false)
const detailedId = shallowRef<string>()
const detailed = computed(() => assets.value.find(({ id }) => id === detailedId.value))

function showDetails({ id }: Asset) {
  detailedId.value = id
  detailsOpen.value = true
}

async function insertDetailed(asset: Asset) {
  await insert(asset)
  detailsOpen.value = false
}

onMounted(() => libraries.refresh(editor))
</script>

<template>
  <section data-test-id="assets-panel" class="flex min-h-0 flex-1 flex-col overflow-hidden">
    <div class="flex shrink-0 items-center gap-2 px-2 py-2">
      <AppInput
        v-model="query"
        type="search"
        data-test-id="assets-search"
        size="sm"
        class="min-w-0 flex-1"
        :placeholder="panels.searchLocalComponents"
      />
      <LibrariesButton />
      <SegmentedControl
        v-model="view"
        data-test-id="assets-view-toggle"
        :options="views"
        :label="panels.assetView"
        :ui="{ root: 'w-16', item: 'px-1' }"
      >
        <template #option="{ option }">
          <icon-hugeicons-layout-grid v-if="option.value === 'grid'" class="size-3" />
          <icon-hugeicons-list v-else class="size-3" />
        </template>
      </SegmentedControl>
    </div>

    <div class="scrollbar-thin flex min-h-0 flex-1 flex-col overflow-y-auto px-2 pb-2">
      <section v-for="shelf in shelves" :key="shelf.id" class="mb-3">
        <h2 class="mb-1 px-1 text-[11px] text-muted">{{ shelf.name }}</h2>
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
        v-if="shelves.length === 0"
        data-test-id="assets-empty"
        :label="panels.noLocalComponents"
        size="compact"
      >
        <template #icon><icon-hugeicons-component class="size-4" /></template>
      </AppPlaceholder>
    </div>

    <AssetDetailsDialog
      v-if="detailed"
      v-model:open="detailsOpen"
      :asset="detailed"
      @insert="insertDetailed(detailed)"
    />
  </section>
</template>
