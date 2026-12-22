<script setup lang="ts">
import {
  ContextMenuItem,
  ContextMenuPortal,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger
} from 'reka-ui'

import { editorCommandMetadata, vTestId, type MenuActionNode, type MenuEntry } from '@kalka/vue'

import AppShortcutText from '@/components/ui/menu/AppShortcutText.vue'
import { menu, useMenuUI } from '@/components/ui/menu/menu'

/** The rows of the canvas's context menu, down through its submenus. */
const { items } = defineProps<{ items: MenuEntry[] }>()

const ui = useMenuUI({ content: 'w-max max-w-96' })
const component = menu({ tone: 'component' })
const componentShortcut = { base: 'text-component/60' }

/** Commands about components show in the components' own colour. */
function isComponentCommand({ id }: MenuActionNode): boolean {
  return id !== undefined && /Component|Instance/.test(id)
}

function itemTestId({ testId, id }: MenuActionNode): string | undefined {
  return testId ?? (id && editorCommandMetadata(id).contextTestId)
}
</script>

<template>
  <template v-for="(item, index) in items" :key="index">
    <ContextMenuSeparator v-if="item.separator" :class="ui.separator" />
    <ContextMenuSub v-else-if="item.sub">
      <ContextMenuSubTrigger v-test-id="item.testId" :class="ui.item">
        <span class="min-w-0 flex-1 truncate">{{ item.label }}</span>
        <icon-hugeicons-chevron-right class="size-3.5 text-muted" />
      </ContextMenuSubTrigger>
      <ContextMenuPortal>
        <ContextMenuSubContent :class="ui.content">
          <CanvasMenuItems :items="item.sub" />
        </ContextMenuSubContent>
      </ContextMenuPortal>
    </ContextMenuSub>
    <ContextMenuItem
      v-else
      v-test-id="itemTestId(item)"
      :class="isComponentCommand(item) ? component.item() : ui.item"
      :disabled="item.disabled"
      @select="item.action?.()"
    >
      <span class="min-w-0 flex-1 truncate">{{ item.label }}</span>
      <AppShortcutText
        v-if="item.shortcut"
        :ui="isComponentCommand(item) ? componentShortcut : undefined"
        >{{ item.shortcut }}</AppShortcutText
      >
    </ContextMenuItem>
  </template>
</template>
