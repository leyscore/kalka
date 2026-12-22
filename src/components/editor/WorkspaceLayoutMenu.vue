<script setup lang="ts">
import {
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuItemIndicator,
  DropdownMenuPortal,
  DropdownMenuRoot,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from 'reka-ui'
import { computed } from 'vue'

import { useI18n } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import { appMenuShortcutLabel } from '@/app/shell/menu/shortcut'
import { toggleIslands } from '@/app/shell/workspace/islands'
import {
  islandsOn,
  PANEL_PLACEMENTS,
  resetWorkspaceLayout,
  setPanelPlacement,
  setToolbarEdge,
  TOOLBAR_EDGES,
  workspaceLayout
} from '@/app/shell/workspace/layout'
import WorkspaceLayoutChoice from '@/components/editor/WorkspaceLayoutChoice.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import AppShortcutText from '@/components/ui/menu/AppShortcutText.vue'
import { menuItem, useMenuUI } from '@/components/ui/menu/menu'

/**
 * How the editor sits around the canvas: the full-screen canvas in islands, the edge the toolbar
 * stands on, and whether each side panel is docked, floating or hidden.
 */
const { buttonClass } = defineProps<{ buttonClass?: string }>()

const store = useEditorStore()
const { editor, menu } = useI18n()

const edges = computed(() => {
  const labels = {
    bottom: editor.value.edgeBottom,
    top: editor.value.edgeTop,
    left: editor.value.edgeLeft,
    right: editor.value.edgeRight
  }
  return TOOLBAR_EDGES.map((value) => ({ value, label: labels[value] }))
})
const placements = computed(() => {
  const labels = {
    docked: editor.value.panelDocked,
    floating: editor.value.panelFloating,
    hidden: editor.value.panelHidden
  }
  return PANEL_PLACEMENTS.map((value) => ({ value, label: labels[value] }))
})
const sides = computed(
  () =>
    [
      { side: 'left', heading: editor.value.leftPanel },
      { side: 'right', heading: editor.value.rightPanel }
    ] as const
)

const styles = useMenuUI({ content: 'min-w-56' })
</script>

<template>
  <DropdownMenuRoot :modal="false">
    <DropdownMenuTrigger as-child>
      <IconButton
        data-test-id="workspace-layout-menu"
        side="bottom"
        :label="editor.workspaceLayout"
        :class="buttonClass"
      >
        <icon-hugeicons-layout-01 class="size-[15px]" />
      </IconButton>
    </DropdownMenuTrigger>
    <DropdownMenuPortal>
      <DropdownMenuContent side="bottom" align="end" :side-offset="6" :class="styles.content">
        <DropdownMenuCheckboxItem
          data-test-id="workspace-layout-islands"
          :model-value="islandsOn"
          :class="menuItem({ class: 'relative pl-7' })"
          @update:model-value="toggleIslands(store)"
        >
          <DropdownMenuItemIndicator class="absolute left-2">
            <icon-hugeicons-check class="size-3.5" />
          </DropdownMenuItemIndicator>
          {{ menu.fullScreenCanvas }}
          <AppShortcutText>{{ appMenuShortcutLabel('toggle-islands') }}</AppShortcutText>
        </DropdownMenuCheckboxItem>
        <DropdownMenuSeparator :class="styles.separator" />
        <WorkspaceLayoutChoice
          name="toolbar"
          :heading="editor.toolbarPosition"
          :options="edges"
          :model-value="workspaceLayout.toolbar"
          @update:model-value="setToolbarEdge"
        />
        <template v-for="{ side, heading } in sides" :key="side">
          <DropdownMenuSeparator :class="styles.separator" />
          <!-- Over the full-screen canvas the panels are islands, so their placement waits. -->
          <WorkspaceLayoutChoice
            :name="side"
            :heading="heading"
            :options="placements"
            :disabled="islandsOn"
            :model-value="workspaceLayout[side]"
            @update:model-value="setPanelPlacement(side, $event)"
          />
        </template>
        <DropdownMenuSeparator :class="styles.separator" />
        <DropdownMenuItem
          data-test-id="workspace-layout-reset"
          :class="menuItem({ justify: 'start', class: 'relative pl-7' })"
          @select="resetWorkspaceLayout"
        >
          {{ editor.resetLayout }}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenuPortal>
  </DropdownMenuRoot>
</template>
