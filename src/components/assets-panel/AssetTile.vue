<script setup lang="ts">
import { computed } from 'vue'

import { useI18n } from '@kalka/vue'

import type { Asset } from '@/app/editor/assets/catalog'
import { layerIcon } from '@/app/editor/icons/layers'
import { openExternalLink } from '@/app/shell/ui'
import AssetThumbnail from '@/components/assets-panel/AssetThumbnail.vue'
import AppButton from '@/components/ui/button/AppButton.vue'
import Tip from '@/components/ui/overlay/Tip.vue'
import { useSlotClasses } from '@/components/ui/styles'
import { ASSET_GRID_THUMBNAIL_SIZE, ASSET_LIST_THUMBNAIL_SIZE } from '@/constants'
import { assetTile, type AssetView } from '@/theme/assets/tile'

/**
 * A component on its shelf. A click opens its details; from the keyboard Enter or Space inserts
 * it, and Enter with the command key opens the details.
 */
const { asset, view, joining } = defineProps<{
  asset: Asset
  view: AssetView
  /** The component is on its way in from its library. */
  joining: boolean
}>()
const emit = defineEmits<{ open: []; insert: [] }>()

const { panels, commands } = useI18n()
const classes = useSlotClasses(
  () => assetTile({ view }),
  () => undefined
)

const own = computed(() => (asset.origin === 'document' ? asset : null))

/** What a row has room to add under the name. */
const notes = computed(() => {
  if (view === 'grid') return null
  const { count = 0, properties = [], conflicting = false } = own.value?.variants ?? {}
  const names = properties.map(({ name }) => name).join(', ')
  return { variants: names && panels.value.assetVariantSummary({ count, names }), conflicting }
})

function onKeydown(event: KeyboardEvent) {
  const enter = event.code === 'Enter'
  if (!enter && event.code !== 'Space') return
  event.preventDefault()
  if (enter && (event.metaKey || event.ctrlKey)) emit('open')
  else emit('insert')
}
</script>

<template>
  <div
    role="button"
    tabindex="0"
    data-test-id="asset-item"
    :data-asset-id="asset.id"
    :data-view="view"
    :draggable="!own || own.componentId !== null"
    :aria-busy="joining"
    :class="classes.root"
    @click="emit('open')"
    @keydown="onKeydown"
  >
    <AssetThumbnail
      v-if="own?.componentId"
      :node-id="own.componentId"
      :alt="`${asset.name} preview`"
      :size="view === 'grid' ? ASSET_GRID_THUMBNAIL_SIZE : ASSET_LIST_THUMBNAIL_SIZE"
    />
    <component
      :is="layerIcon({ type: asset.type, layoutMode: 'NONE' })"
      v-else
      :class="classes.glyph"
      aria-hidden="true"
    />
    <span :class="classes.text">
      <span :class="classes.title">
        <span data-test-id="asset-name" :class="classes.name">{{ asset.name }}</span>
        <span v-if="asset.libraryKey" data-test-id="asset-library-badge" :class="classes.badge">
          {{ panels.assetLibraryBadge }}
        </span>
      </span>
      <template v-if="notes">
        <span v-if="notes.variants" data-test-id="asset-variant-summary" :class="classes.note">
          {{ notes.variants }}
        </span>
        <span v-if="asset.description" data-test-id="asset-description" :class="classes.note">
          {{ asset.description }}
        </span>
        <span
          v-if="notes.conflicting"
          data-test-id="asset-variant-conflict"
          :class="classes.warning"
        >
          {{ panels.duplicateVariantValues }}
        </span>
      </template>
    </span>
    <div v-if="view === 'list'" :class="classes.actions">
      <Tip v-if="asset.link && !asset.link.displayName" :label="panels.openDocumentation">
        <AppButton
          shape="square"
          data-test-id="asset-docs"
          @pointerdown.stop
          @click.stop="openExternalLink(asset.link.uri)"
        >
          <icon-hugeicons-book-open-01 class="size-3" />
        </AppButton>
      </Tip>
      <Tip :label="commands.createInstance">
        <AppButton
          shape="square"
          data-test-id="asset-insert"
          :disabled="joining"
          @pointerdown.stop
          @click.stop="emit('insert')"
        >
          <icon-hugeicons-plus class="size-3" />
        </AppButton>
      </Tip>
    </div>
  </div>
</template>
