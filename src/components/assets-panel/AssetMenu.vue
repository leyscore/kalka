<script setup lang="ts">
import {
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuPortal,
  ContextMenuRoot,
  ContextMenuTrigger
} from 'reka-ui'

import { useI18n } from '@kalka/vue'

import type { Asset } from '@/app/editor/assets/catalog'
import { useMenuUI } from '@/components/ui/menu/menu'

/** Right-click menu of the asset in its slot; a library's asset has no layer here to go to. */
const { asset } = defineProps<{ asset: Asset }>()
const emit = defineEmits<{ goToMain: []; toggleHidden: []; details: [] }>()

const { panels } = useI18n()
const menu = useMenuUI({ content: 'min-w-44' })
</script>

<template>
  <ContextMenuRoot>
    <ContextMenuTrigger as-child><slot /></ContextMenuTrigger>
    <ContextMenuPortal>
      <ContextMenuContent :class="menu.content">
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
      </ContextMenuContent>
    </ContextMenuPortal>
  </ContextMenuRoot>
</template>
