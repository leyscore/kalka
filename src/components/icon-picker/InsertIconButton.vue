<script setup lang="ts">
import IconSmilePlus from '~icons/hugeicons/smile-plus'

import { usePanelMessages } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import { toast } from '@/app/shell/ui'
import IconPicker from '@/components/icon-picker/IconPicker.vue'
import { useToolbarPopoverSide } from '@/components/Toolbar/edge'
import ToolButton from '@/components/Toolbar/ToolButton.vue'
import type { ToolbarUI } from '@/components/Toolbar/types'

/** The toolbar's button that puts an icon on the canvas. The Insert Icon command opens it too. */
const { ui, mobile = false } = defineProps<{ ui?: ToolbarUI; mobile?: boolean }>()

const editor = useEditorStore()
const messages = usePanelMessages()
const side = useToolbarPopoverSide()

async function insert(icon: string) {
  try {
    await editor.insertIcon(icon)
  } catch {
    toast.error(messages.value.insertIconFailed)
  }
}
</script>

<template>
  <IconPicker
    v-model:open="editor.state.iconPickerOpen"
    :heading="messages.insertIcon"
    :tooltip="messages.insertIcon"
    :side
    align="center"
    @select="insert"
  >
    <template #trigger>
      <ToolButton
        :icon="IconSmilePlus"
        :label="messages.insertIcon"
        :active="editor.state.iconPickerOpen"
        :mobile
        :ui
      />
    </template>
  </IconPicker>
</template>
