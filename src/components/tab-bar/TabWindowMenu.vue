<script setup lang="ts">
import { computed } from 'vue'

import { useI18n } from '@kalka/vue'

import { otherEditorWindows } from '@/app/shell/editor-windows/list'
import { moveTabWithFeedback } from '@/app/shell/editor-windows/move'
import MenuRows from '@/components/menu-rows/MenuRows.vue'
import type { MenuActionGroup } from '@/components/menu-rows/rows'
import PointerMenu from '@/components/ui/menu/PointerMenu.vue'
import { IS_TAURI } from '@/constants'

/** A design tab's context menu in the desktop app: move it to a new window or another one. */
const { tabId } = defineProps<{ tabId: string }>()
defineSlots<{ default: () => unknown }>()

const { menu } = useI18n()

/** The other windows are named by the document each shows, as the Window menu checks it. */
const groups = computed((): MenuActionGroup[] => [
  {
    actions: [
      {
        id: 'tab-move-new-window',
        label: menu.value.moveTabToNewWindow,
        run: () => moveTabWithFeedback(tabId, null)
      }
    ]
  },
  {
    heading: menu.value.moveTabToWindow,
    actions: otherEditorWindows.value.map(({ label, documents }) => ({
      id: `tab-move-${label}`,
      label: (documents.find(({ active }) => active) ?? documents.at(0))?.name ?? label,
      run: () => moveTabWithFeedback(tabId, label)
    }))
  }
])
</script>

<template>
  <slot v-if="!IS_TAURI" />
  <PointerMenu v-else :modal="false">
    <template #area><slot /></template>
    <MenuRows :groups="groups" />
  </PointerMenu>
</template>
