<script setup lang="ts">
import { DropdownMenuContent, DropdownMenuPortal, DropdownMenuRoot } from 'reka-ui'
import type { VNode } from 'vue'

import { useRetainedPopup } from '@kalka/vue'

import MenuRows from '@/components/menu-rows/MenuRows.vue'
import type { MenuAction, MenuActionGroup } from '@/components/menu-rows/rows'
import { useMenuUI } from '@/components/ui/menu/menu'

/**
 * A menu described as data: the owner lists the actions and puts the `DropdownMenuTrigger` that
 * opens them in the default slot.
 */
const {
  align = 'end',
  groups,
  modal = true,
  width
} = defineProps<{
  groups: readonly MenuActionGroup[]
  /** A minimum width class, such as `min-w-44`. */
  width: string
  align?: 'start' | 'end'
  modal?: boolean
}>()
const emit = defineEmits<{ closeAutoFocus: [event: Event] }>()
defineSlots<{ default(): VNode[]; icon?(props: { action: MenuAction }): VNode[] }>()

const open = defineModel<boolean>('open', { default: false })
const { portalActive } = useRetainedPopup(open)
const { content } = useMenuUI({ content: width })
</script>

<template>
  <DropdownMenuRoot v-model:open="open" :modal="modal">
    <slot />
    <DropdownMenuPortal v-if="portalActive">
      <DropdownMenuContent
        side="bottom"
        :align="align"
        :side-offset="4"
        :class="content"
        @close-auto-focus="emit('closeAutoFocus', $event)"
      >
        <MenuRows :groups="groups">
          <template v-if="$slots.icon" #icon="{ action }">
            <slot name="icon" :action="action" />
          </template>
        </MenuRows>
      </DropdownMenuContent>
    </DropdownMenuPortal>
  </DropdownMenuRoot>
</template>
