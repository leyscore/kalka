<script setup lang="ts">
import {
  ContextMenuItem,
  ContextMenuPortal,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger
} from 'reka-ui'
import { computed } from 'vue'

import { editorCommandMetadata, vTestId, type MenuActionNode, type MenuEntry } from '@kalka/vue'

import { menu } from '@/components/ui/menu/menu'
import { slotClasses } from '@/components/ui/styles'

/** The rows of the canvas's context menu, down through its submenus. */
const { items } = defineProps<{ items: MenuEntry[] }>()

const ui = slotClasses(menu({ justify: 'start' }), {
  content: 'w-max max-w-96',
  shortcut: 'pl-6'
})
const component = menu({ tone: 'component', justify: 'start' })

/** Once one row has an icon, the others keep its place so every label starts at the same edge. */
const hasIcons = computed(() => items.some((item) => !item.separator && item.icon))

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
        <span v-if="hasIcons" :class="ui.iconPlace" />
        <span class="min-w-0 flex-1 truncate">{{ item.label }}</span>
        <icon-hugeicons-chevron-right class="size-3.5 text-muted" />
      </ContextMenuSubTrigger>
      <ContextMenuPortal>
        <ContextMenuSubContent :collision-padding="8" :class="ui.content">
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
      <span
        v-if="hasIcons"
        :class="isComponentCommand(item) ? component.iconPlace() : ui.iconPlace"
      >
        <component :is="item.icon" v-if="item.icon" class="size-3.5" aria-hidden="true" />
      </span>
      <span class="min-w-0 flex-1 truncate">{{ item.label }}</span>
      <span
        v-if="item.shortcut"
        :class="isComponentCommand(item) ? component.shortcut({ class: 'pl-6' }) : ui.shortcut"
      >
        {{ item.shortcut }}
      </span>
    </ContextMenuItem>
  </template>
</template>
