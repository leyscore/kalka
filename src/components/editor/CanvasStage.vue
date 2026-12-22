<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, useTemplateRef } from 'vue'

import { pictureBoardHost } from '@/app/ai/questions/board'
import { openFolderFile } from '@/app/document/folder/view'
import { toast } from '@/app/shell/ui'
import { toolbarEdge } from '@/app/shell/workspace/layout'
import CanvasSplitRoot from '@/components/canvas/CanvasSplitRoot.vue'
import ActiveRoomOverlay from '@/components/collab-room/ActiveRoomOverlay.vue'
import FolderFileView from '@/components/folder/FolderFileView.vue'
import FontStatusBanner from '@/components/font-status/FontStatusBanner.vue'
import LibraryUpdatesNotice from '@/components/libraries/LibraryUpdatesNotice.vue'
import Toolbar from '@/components/Toolbar/Toolbar.vue'
import { canvasStage } from '@/theme/workspace'

/**
 * The desktop editor's canvas, with its tools and notices. A file of the folder takes the
 * canvas's place, tools and the `tools` slot included, until it is closed.
 */
const { islands = false } = defineProps<{ islands?: boolean }>()

// Notifications come up at the top centre of the canvas, where nothing else sits, in one column
// over the font notices; once read they wait in the top bar's bell.
const notifications = useTemplateRef<HTMLElement>('notifications')
// The screens an agent found lie over the canvas and its tools.
const board = useTemplateRef<HTMLElement>('found')
onMounted(() => {
  pictureBoardHost.value = board.value
  toast.host.value = notifications.value
})
onBeforeUnmount(() => {
  if (pictureBoardHost.value === board.value) pictureBoardHost.value = null
  if (toast.host.value === notifications.value) toast.host.value = null
})

const styles = computed(() => canvasStage({ islands }))
</script>

<template>
  <div :class="styles.root()">
    <CanvasSplitRoot />
    <ActiveRoomOverlay />
    <FolderFileView />
    <template v-if="!openFolderFile">
      <Toolbar />
      <slot name="tools" />
    </template>
    <div data-slot="canvas-notices" :data-toolbar-edge="toolbarEdge" :class="styles.notices()">
      <div :class="styles.column()">
        <div ref="notifications" data-slot="notification-stack" class="contents" />
        <FontStatusBanner />
      </div>
    </div>
    <div ref="found" class="contents" />
    <LibraryUpdatesNotice />
  </div>
</template>
