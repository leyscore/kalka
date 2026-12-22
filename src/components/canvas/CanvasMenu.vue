<script setup lang="ts">
import {
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuPortal,
  ContextMenuRoot,
  ContextMenuTrigger
} from 'reka-ui'
import { computed } from 'vue'

import { useMenuMessages } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import { useCanvasMenu } from '@/app/editor/canvas/menu/use'
import CanvasMenuItems from '@/components/canvas/CanvasMenuItems.vue'
import { useMenuUI } from '@/components/ui/menu/menu'

/**
 * Opens the selection's menu by a right click on the element in the slot: the canvas, or a list
 * of what is on it. A `contextmenu` listener selects what was clicked before the menu shows.
 */
defineOptions({ inheritAttrs: false })
const store = useEditorStore()
const messages = useMenuMessages()
const entries = useCanvasMenu()
const { content, item } = useMenuUI({ content: 'min-w-56 max-w-96' })

/** A selected guide is all the menu acts on. */
const guide = computed(() => store.state.guides.selected)

function removeGuide() {
  if (!guide.value) return
  store.removeGuide(guide.value.ownerId, guide.value.guideId)
  store.setSelectedGuide(null)
}
</script>

<template>
  <ContextMenuRoot :modal="false">
    <ContextMenuTrigger v-bind="$attrs" as-child><slot /></ContextMenuTrigger>
    <ContextMenuPortal>
      <!-- Closing hands focus back to the canvas; when that lands just after a quick reopen, it
           must not close the new menu. Clicks outside and Escape still close it. -->
      <ContextMenuContent
        align="start"
        :side-offset="2"
        :collision-padding="8"
        :class="content"
        @close-auto-focus.prevent
      >
        <ContextMenuItem v-if="guide" data-property="guide" :class="item" @select="removeGuide">
          <span>{{ messages.removeGuide }}</span>
        </ContextMenuItem>
        <CanvasMenuItems v-else :items="entries" />
      </ContextMenuContent>
    </ContextMenuPortal>
  </ContextMenuRoot>
</template>
