<script setup lang="ts">
import { DialogClose, DialogTitle } from 'reka-ui'
import { computed } from 'vue'

import { useI18n } from '@kalka/vue'

import type { Asset } from '@/app/editor/assets/catalog'
import { layerIcon } from '@/app/editor/icons/layers'
import { openExternalLink } from '@/app/shell/ui'
import AssetFact from '@/components/assets-panel/AssetFact.vue'
import AssetPreview from '@/components/assets-panel/AssetPreview.vue'
import AppButton from '@/components/ui/button/AppButton.vue'
import { AppDialogRoot, useDialogUI } from '@/components/ui/dialog'
import { slotClasses } from '@/components/ui/styles'
import { assetDetails } from '@/theme/assets/details'

const { asset } = defineProps<{ asset: Asset }>()
const open = defineModel<boolean>('open', { required: true })
const emit = defineEmits<{ insert: [] }>()

const { panels } = useI18n()
const dialog = useDialogUI()
const classes = slotClasses(assetDetails())

/** What only a component of this document has. */
const own = computed(() => (asset.origin === 'document' ? asset : null))
const kind = computed(() =>
  asset.type === 'COMPONENT_SET' ? panels.value.componentSet : panels.value.component
)
</script>

<template>
  <AppDialogRoot v-model:open="open" size="lg" data-test-id="asset-details-dialog">
    <header :class="classes.header">
      <div :class="classes.identity">
        <component
          :is="layerIcon({ type: asset.type, layoutMode: 'NONE' })"
          :class="classes.icon"
        />
        <div class="min-w-0">
          <DialogTitle :class="dialog.title" class="truncate">{{ asset.name }}</DialogTitle>
          <p :class="classes.kind">
            {{ kind
            }}<template v-if="own?.variants.count">, {{ own.variants.count }} variants</template>
          </p>
        </div>
      </div>
      <DialogClose data-test-id="asset-details-close" :class="classes.close">
        <icon-hugeicons-x class="size-4" />
      </DialogClose>
    </header>

    <div :class="classes.body">
      <div :class="classes.aside">
        <AssetPreview :asset />
        <AppButton
          color="primary"
          variant="solid"
          size="md"
          data-test-id="asset-details-insert"
          class="mt-3 w-full"
          @click="emit('insert')"
        >
          {{ panels.insertInstance }}
        </AppButton>
      </div>

      <div :class="classes.facts">
        <AssetFact v-if="asset.description" :heading="panels.description" class="mb-4">
          <p data-test-id="asset-details-description" :class="classes.description">
            {{ asset.description }}
          </p>
        </AssetFact>
        <AssetFact v-if="asset.libraryKey" :heading="panels.assetLibraryBadge" class="mb-4">
          <p data-test-id="asset-details-library" :class="classes.libraryKey">
            {{ own ? asset.libraryKey : asset.shelf.name }}
          </p>
        </AssetFact>
        <!-- A named link is to the work a component was made from, which its author is owed. -->
        <AssetFact
          v-if="asset.link"
          :heading="asset.link.displayName ? panels.assetMadeFrom : panels.documentation"
          class="mb-4"
        >
          <AppButton
            color="primary"
            variant="link"
            size="xs"
            data-test-id="asset-details-docs"
            class="mt-1"
            @click="openExternalLink(asset.link.uri)"
          >
            <template v-if="asset.link.displayName">
              {{ asset.link.displayName }}
              <icon-hugeicons-arrow-up-right-01 class="size-3" />
            </template>
            <template v-else>
              <icon-hugeicons-book-open-01 class="size-3" />
              {{ panels.openDocs }}
            </template>
          </AppButton>
        </AssetFact>
        <AssetFact v-if="own?.variants.properties.length" :heading="panels.properties">
          <div :class="classes.properties">
            <div
              v-for="{ name, values } in own.variants.properties"
              :key="name"
              data-test-id="asset-details-property"
              :class="classes.property"
            >
              <div :class="classes.propertyName">{{ name }}</div>
              <div :class="classes.propertyValues">{{ values.join(', ') }}</div>
            </div>
          </div>
        </AssetFact>
      </div>
    </div>
  </AppDialogRoot>
</template>
