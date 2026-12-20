<script setup lang="ts">
import {
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuItemIndicator,
  DropdownMenuLabel,
  DropdownMenuPortal,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuRoot,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from 'reka-ui'
import { computed } from 'vue'

import { formatShortcut, useI18n } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import { appMenuShortcut } from '@/app/shell/menu/shortcut'
import { toggleIslands } from '@/app/shell/workspace/islands'
import {
  islandsOn,
  PANEL_PLACEMENTS,
  resetWorkspaceLayout,
  setPanelPlacement,
  setToolbarEdge,
  TOOLBAR_EDGES,
  workspaceLayout,
  type PanelPlacement,
  type ToolbarEdge,
  type WorkspaceSide
} from '@/app/shell/workspace/layout'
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
const menuCls = useMenuUI({ content: 'min-w-56' })
const itemCls = menuItem({ justify: 'start', class: 'relative pl-7' })
const shortcutItemCls = menuItem({ class: 'relative pl-7' })
const islandsShortcut = computed(() => formatShortcut(appMenuShortcut('toggle-islands')) ?? '')

const edgeLabels = computed<Record<ToolbarEdge, string>>(() => ({
  bottom: editor.value.edgeBottom,
  top: editor.value.edgeTop,
  left: editor.value.edgeLeft,
  right: editor.value.edgeRight
}))
const placementLabels = computed<Record<PanelPlacement, string>>(() => ({
  docked: editor.value.panelDocked,
  floating: editor.value.panelFloating,
  hidden: editor.value.panelHidden
}))
const sides = computed<{ side: WorkspaceSide; label: string }[]>(() => [
  { side: 'left', label: editor.value.leftPanel },
  { side: 'right', label: editor.value.rightPanel }
])

function pickEdge(value: unknown) {
  const edge = TOOLBAR_EDGES.find((candidate) => candidate === value)
  if (edge) setToolbarEdge(edge)
}

function pickPlacement(side: WorkspaceSide, value: unknown) {
  const placement = PANEL_PLACEMENTS.find((candidate) => candidate === value)
  if (placement) setPanelPlacement(side, placement)
}
</script>

<template>
  <DropdownMenuRoot :modal="false">
    <DropdownMenuTrigger as-child>
      <IconButton
        :label="editor.workspaceLayout"
        side="bottom"
        data-test-id="workspace-layout-menu"
        :class="buttonClass"
      >
        <icon-hugeicons-layout-01 class="size-[15px]" />
      </IconButton>
    </DropdownMenuTrigger>
    <DropdownMenuPortal>
      <DropdownMenuContent side="bottom" align="end" :side-offset="6" :class="menuCls.content">
        <DropdownMenuCheckboxItem
          data-test-id="workspace-layout-islands"
          :model-value="islandsOn"
          :class="shortcutItemCls"
          @update:model-value="toggleIslands(store)"
        >
          <DropdownMenuItemIndicator class="absolute left-2">
            <icon-hugeicons-check class="size-3.5" />
          </DropdownMenuItemIndicator>
          {{ menu.fullScreenCanvas }}
          <AppShortcutText>{{ islandsShortcut }}</AppShortcutText>
        </DropdownMenuCheckboxItem>
        <DropdownMenuSeparator :class="menuCls.separator" />
        <DropdownMenuLabel :class="menuCls.label">{{ editor.toolbarPosition }}</DropdownMenuLabel>
        <DropdownMenuRadioGroup
          :model-value="workspaceLayout.toolbar"
          @update:model-value="pickEdge"
        >
          <DropdownMenuRadioItem
            v-for="edge in TOOLBAR_EDGES"
            :key="edge"
            :value="edge"
            :data-test-id="`workspace-layout-toolbar-${edge}`"
            :class="itemCls"
          >
            <DropdownMenuItemIndicator class="absolute left-2">
              <icon-hugeicons-check class="size-3.5" />
            </DropdownMenuItemIndicator>
            {{ edgeLabels[edge] }}
          </DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
        <!-- Over the full-screen canvas the panels are islands, so their placement waits. -->
        <template v-for="{ side, label } in sides" :key="side">
          <DropdownMenuSeparator :class="menuCls.separator" />
          <DropdownMenuLabel :class="menuCls.label">{{ label }}</DropdownMenuLabel>
          <DropdownMenuRadioGroup
            :model-value="workspaceLayout[side]"
            @update:model-value="pickPlacement(side, $event)"
          >
            <DropdownMenuRadioItem
              v-for="placement in PANEL_PLACEMENTS"
              :key="placement"
              :value="placement"
              :disabled="islandsOn"
              :data-test-id="`workspace-layout-${side}-${placement}`"
              :class="itemCls"
            >
              <DropdownMenuItemIndicator class="absolute left-2">
                <icon-hugeicons-check class="size-3.5" />
              </DropdownMenuItemIndicator>
              {{ placementLabels[placement] }}
            </DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
        </template>
        <DropdownMenuSeparator :class="menuCls.separator" />
        <DropdownMenuItem
          :class="itemCls"
          data-test-id="workspace-layout-reset"
          @select="resetWorkspaceLayout"
        >
          {{ editor.resetLayout }}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenuPortal>
  </DropdownMenuRoot>
</template>
