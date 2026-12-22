<script setup lang="ts">
import { DropdownMenuItem } from 'reka-ui'
import IconNew from '~icons/hugeicons/file-plus'
import IconOpen from '~icons/hugeicons/folder-open'
import IconExport from '~icons/hugeicons/image-down'
import IconSave from '~icons/hugeicons/save'
import IconZoomToFit from '~icons/hugeicons/zoom-in'

import { useEditorCommands, useMenuMessages } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import { openFileDialog } from '@/app/shell/menu/use'
import HudButton from '@/components/mobile-hud/HudButton.vue'
import DropdownFrame from '@/components/ui/menu/DropdownFrame.vue'
import { useMenuUI } from '@/components/ui/menu/menu'

const messages = useMenuMessages()
const store = useEditorStore()
const { getCommand } = useEditorCommands()

async function newDocument() {
  const { createTab } = await import('@/app/tabs')
  createTab()
}

const items = [
  { icon: IconNew, label: 'New', run: newDocument },
  { icon: IconOpen, label: 'Open…', run: openFileDialog },
  { icon: IconSave, label: 'Save', run: () => store.saveFigFile() },
  { icon: IconExport, label: 'Export…', run: () => store.exportSelection(1, 'png') },
  { icon: IconZoomToFit, label: 'Zoom to fit', run: () => getCommand('view.zoomFit').run() }
]

const { content, item: row } = useMenuUI({
  content: 'w-48 p-1.5',
  item: 'w-full gap-2.5 rounded-lg border-none bg-transparent px-2.5 py-2 active:bg-hover'
})
</script>

<template>
  <DropdownFrame side="bottom" align="end" :panel-class="content">
    <template #trigger>
      <HudButton icon-only :label="messages.file">
        <icon-hugeicons-menu class="size-3.5" />
      </HudButton>
    </template>
    <DropdownMenuItem
      v-for="{ icon, label, run } in items"
      :key="label"
      :class="row"
      @click="run()"
    >
      <component :is="icon" class="size-4 text-muted" />
      <span>{{ label }}</span>
    </DropdownMenuItem>
  </DropdownFrame>
</template>
