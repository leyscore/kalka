<script setup lang="ts">
import { ContextMenuItem } from 'reka-ui'

import { useI18n } from '@kalka/vue'

import type { Asset } from '@/app/editor/assets/catalog'
import PointerMenu from '@/components/ui/menu/PointerMenu.vue'

/** Right-click menu of the asset in its slot; a library's asset has no layer here to go to. */
const { asset } = defineProps<{ asset: Asset }>()
const emit = defineEmits<{ goToMain: []; toggleHidden: []; details: [] }>()

const { panels } = useI18n()
</script>

<template>
  <PointerMenu :ui="{ content: 'min-w-44' }">
    <template #area><slot /></template>
    <template #default="{ classes: menu }">
      <template v-if="asset.origin === 'document'">
        <ContextMenuItem
          data-test-id="asset-context-go-to-main"
          :class="menu.item"
          @select="emit('goToMain')"
        >
          {{ panels.goToMainComponent }}
        </ContextMenuItem>
        <ContextMenuItem
          data-test-id="asset-context-hide-when-publishing"
          :class="menu.item"
          @select="emit('toggleHidden')"
        >
          {{ panels.componentHiddenFromPublishing }}
          <icon-hugeicons-tick-02 v-if="asset.hidden" class="size-3" />
        </ContextMenuItem>
      </template>
      <ContextMenuItem
        data-test-id="asset-context-view-details"
        :class="menu.item"
        @select="emit('details')"
      >
        {{ panels.viewDetails }}
      </ContextMenuItem>
    </template>
  </PointerMenu>
</template>
