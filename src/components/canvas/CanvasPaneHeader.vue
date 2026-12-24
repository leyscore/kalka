<script setup lang="ts">
import { DropdownMenuItem } from 'reka-ui'
import { tv } from 'tailwind-variants'
import { computed } from 'vue'
import IconColumns from '~icons/hugeicons/layout-2-column'
import IconRows from '~icons/hugeicons/rows-2'

import { useI18n } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import IconButton from '@/components/ui/button/IconButton.vue'
import ButtonMenu from '@/components/ui/menu/ButtonMenu.vue'
import { menuItem, useMenuUI } from '@/components/ui/menu/menu'
import { useSlotClasses } from '@/components/ui/styles'
import theme from '@/theme/canvas-pane-header'

/** Names a canvas of a split view by its page and zoom, and splits or closes it. */
const { paneId } = defineProps<{ paneId: string }>()

const store = useEditorStore()
const { menu } = useI18n()

const view = computed(() => {
  const { currentPageId, zoom } = store.getPaneRenderState(paneId)
  const page = store.graph.getNode(currentPageId)
  return { page: page?.name ?? menu.value.view, zoom: Math.round(zoom * 100) }
})
const isActive = computed(() => store.activePaneId.value === paneId)
const splits = computed(
  () =>
    [
      { direction: 'horizontal', label: menu.value.splitRight, icon: IconColumns },
      { direction: 'vertical', label: menu.value.splitDown, icon: IconRows }
    ] as const
)

const styles = tv(theme)
const classes = useSlotClasses(
  () => styles({ active: isActive.value }),
  () => undefined
)
const menuUI = { content: 'min-w-40' }
const { icon: menuIcon } = useMenuUI()
</script>

<template>
  <div
    data-slot="canvas-pane-header"
    :data-active="isActive"
    :class="classes.root"
    @pointerdown="store.setActivePane(paneId)"
  >
    <span :class="classes.title">{{ view.page }}</span>
    <span :class="classes.zoom">{{ view.zoom }}%</span>
    <div :class="classes.actions">
      <ButtonMenu :offset="3" :ui="menuUI">
        <template #trigger>
          <IconButton size="xs" :label="splits.map(({ label }) => label).join(' / ')">
            <icon-hugeicons-panels-top-left :class="classes.icon" />
          </IconButton>
        </template>
        <DropdownMenuItem
          v-for="{ direction, label, icon } in splits"
          :key="direction"
          :class="menuItem({ justify: 'start' })"
          :disabled="!store.canSplitPane.value"
          @select="store.splitPane(paneId, direction)"
        >
          <component :is="icon" :class="menuIcon" />
          <span>{{ label }}</span>
        </DropdownMenuItem>
      </ButtonMenu>
      <IconButton
        side="bottom"
        size="xs"
        :label="menu.closeView"
        :disabled="store.visiblePaneCount.value < 2"
        @click="store.closePane(paneId)"
      >
        <icon-hugeicons-x :class="classes.icon" />
      </IconButton>
    </div>
  </div>
</template>
