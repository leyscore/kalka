<script setup lang="ts">
import { useMenuMessages } from '@kalka/vue'

import type { AppMenuGroup } from '@/app/shell/menu/app-menu'
import AppMenuItems from '@/components/shell/AppMenuItems.vue'
import ButtonMenu from '@/components/ui/menu/ButtonMenu.vue'
import SubMenu from '@/components/ui/menu/SubMenu.vue'

/** The logo that opens the app's menus, each a submenu, so the bar keeps its room for the tabs. */
const { menus } = defineProps<{ menus: AppMenuGroup[] }>()

const messages = useMenuMessages()
</script>

<template>
  <!-- Not modal: an entry may open a dialog, which must own the page as soon as the menu closes, and
       the focus stays where the dialog put it, not back on the logo. -->
  <ButtonMenu
    :modal="false"
    align="start"
    :offset="6"
    :ui="{ content: 'min-w-52' }"
    data-test-id="app-menu"
    @close-auto-focus.prevent
  >
    <template #trigger>
      <button
        type="button"
        data-test-id="app-menu-trigger"
        :aria-label="messages.mainMenu"
        class="no-drag me-1 flex shrink-0 cursor-pointer items-center gap-0.5 rounded-lg p-0.5 pe-1 text-muted outline-none transition-colors hover:bg-(--pill-hover-bg) hover:text-surface focus-visible:ring-1 focus-visible:ring-panel-focus data-[state=open]:bg-(--pill-hover-bg) data-[state=open]:text-surface"
      >
        <slot />
        <icon-hugeicons-chevron-down class="size-3" />
      </button>
    </template>
    <template #default="{ classes }">
      <SubMenu
        v-for="{ label, items } in menus"
        :key="label"
        :label="label"
        :data-test-id="`menubar-${label.toLowerCase()}`"
        :row="classes.item"
        :panel="classes.content"
        :gap="4"
      >
        <AppMenuItems :items="items" />
      </SubMenu>
    </template>
  </ButtonMenu>
</template>
