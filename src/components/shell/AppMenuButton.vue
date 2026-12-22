<script setup lang="ts">
import {
  DropdownMenuContent,
  DropdownMenuPortal,
  DropdownMenuRoot,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger
} from 'reka-ui'

import { useMenuMessages, vTestId } from '@kalka/vue'

import type { AppMenuGroup } from '@/app/shell/menu/app-menu'
import AppMenuItems from '@/components/shell/AppMenuItems.vue'
import { useMenuUI } from '@/components/ui/menu/menu'

/** The logo that opens the app's menus, each a submenu, so the bar keeps its room for the tabs. */
const { menus } = defineProps<{ menus: AppMenuGroup[] }>()

const messages = useMenuMessages()
const ui = useMenuUI({ content: 'min-w-52' })
</script>

<template>
  <!-- Not modal: an entry may open a dialog, which must own the page as soon as the menu closes. -->
  <DropdownMenuRoot :modal="false">
    <DropdownMenuTrigger
      data-test-id="app-menu-trigger"
      :aria-label="messages.mainMenu"
      class="no-drag me-1 flex shrink-0 cursor-pointer items-center gap-0.5 rounded-lg p-0.5 pe-1 text-muted outline-none transition-colors hover:bg-(--pill-hover-bg) hover:text-surface focus-visible:ring-1 focus-visible:ring-panel-focus data-[state=open]:bg-(--pill-hover-bg) data-[state=open]:text-surface"
    >
      <slot />
      <icon-hugeicons-chevron-down class="size-3" />
    </DropdownMenuTrigger>
    <DropdownMenuPortal>
      <!-- An entry may open a dialog: focus stays where the dialog put it, not back on the logo. -->
      <DropdownMenuContent
        data-test-id="app-menu"
        align="start"
        :side-offset="6"
        :class="ui.content"
        @close-auto-focus.prevent
      >
        <DropdownMenuSub v-for="{ label, items } in menus" :key="label">
          <DropdownMenuSubTrigger v-test-id="`menubar-${label.toLowerCase()}`" :class="ui.item">
            <span class="flex-1">{{ label }}</span>
            <icon-hugeicons-chevron-right class="size-3 text-muted" />
          </DropdownMenuSubTrigger>
          <DropdownMenuPortal>
            <DropdownMenuSubContent :side-offset="4" :collision-padding="8" :class="ui.content">
              <AppMenuItems :items="items" />
            </DropdownMenuSubContent>
          </DropdownMenuPortal>
        </DropdownMenuSub>
      </DropdownMenuContent>
    </DropdownMenuPortal>
  </DropdownMenuRoot>
</template>
