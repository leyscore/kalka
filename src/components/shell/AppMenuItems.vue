<script setup lang="ts">
import {
  DropdownMenuCheckboxItem,
  DropdownMenuItem,
  DropdownMenuItemIndicator,
  DropdownMenuSeparator
} from 'reka-ui'

import type { MenuEntry } from '@kalka/vue'

import AppShortcutText from '@/components/ui/menu/AppShortcutText.vue'
import { useMenuUI } from '@/components/ui/menu/menu'
import SubMenu from '@/components/ui/menu/SubMenu.vue'

/** The rows of one of the app's menus, down through its submenus. */
const { items } = defineProps<{ items: MenuEntry[] }>()

const ui = useMenuUI({ content: 'min-w-44' })
</script>

<template>
  <template v-for="(item, index) in items" :key="index">
    <DropdownMenuSeparator v-if="item.separator" :class="ui.separator" />
    <SubMenu
      v-else-if="item.sub?.length"
      :label="item.label"
      :disabled="item.disabled"
      :row="ui.item"
      :panel="ui.content"
      :gap="4"
    >
      <AppMenuItems :items="item.sub" />
    </SubMenu>
    <DropdownMenuCheckboxItem
      v-else-if="item.onCheckedChange"
      :model-value="item.checked"
      :class="ui.item"
      @update:model-value="item.onCheckedChange($event === true)"
    >
      <span class="flex-1">{{ item.label }}</span>
      <DropdownMenuItemIndicator class="text-surface">
        <icon-hugeicons-check class="size-3.5" />
      </DropdownMenuItemIndicator>
    </DropdownMenuCheckboxItem>
    <DropdownMenuItem v-else :class="ui.item" :disabled="item.disabled" @select="item.action?.()">
      <span class="flex-1">{{ item.label }}</span>
      <AppShortcutText v-if="item.shortcut">{{ item.shortcut }}</AppShortcutText>
    </DropdownMenuItem>
  </template>
</template>
