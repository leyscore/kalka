<script setup lang="ts">
import {
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuPortal,
  ContextMenuRoot,
  ContextMenuSeparator,
  ContextMenuTrigger
} from 'reka-ui'
import { computed } from 'vue'

import { useI18n } from '@kalka/vue'

import { otherEditorWindows } from '@/app/shell/editor-windows/list'
import { moveTabWithFeedback } from '@/app/shell/editor-windows/move'
import { useMenuUI } from '@/components/ui/menu/menu'
import { IS_TAURI } from '@/constants'

/** A design tab's context menu in the desktop app: move it to a new window or another one. */
const { tabId } = defineProps<{ tabId: string }>()
defineSlots<{ default: () => unknown }>()

const { menu } = useI18n()
const classes = useMenuUI()

/** The other windows, each by the document it shows, as the Window menu checks it. */
const destinations = computed(() =>
  otherEditorWindows.value.map(({ label, documents }) => {
    const shown = documents.find(({ active }) => active) ?? documents.at(0)
    return { label, name: shown?.name ?? label }
  })
)
</script>

<template>
  <slot v-if="!IS_TAURI" />
  <ContextMenuRoot v-else :modal="false">
    <ContextMenuTrigger as-child><slot /></ContextMenuTrigger>
    <ContextMenuPortal>
      <ContextMenuContent align="start" :side-offset="2" :class="classes.content">
        <ContextMenuItem
          data-test-id="tab-move-new-window"
          :class="classes.item"
          @select="moveTabWithFeedback(tabId, null)"
        >
          <span>{{ menu.moveTabToNewWindow }}</span>
        </ContextMenuItem>
        <template v-if="destinations.length">
          <ContextMenuSeparator :class="classes.separator" />
          <ContextMenuLabel :class="classes.label">{{ menu.moveTabToWindow }}</ContextMenuLabel>
          <ContextMenuItem
            v-for="{ label, name } in destinations"
            :key="label"
            data-test-id="tab-move-window"
            :class="classes.item"
            @select="moveTabWithFeedback(tabId, label)"
          >
            <span>{{ name }}</span>
          </ContextMenuItem>
        </template>
      </ContextMenuContent>
    </ContextMenuPortal>
  </ContextMenuRoot>
</template>
