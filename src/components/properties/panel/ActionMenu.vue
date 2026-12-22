<script setup lang="ts">
import {
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuPortal,
  DropdownMenuRoot,
  DropdownMenuSeparator
} from 'reka-ui'
import { computed, type VNode } from 'vue'

import { useRetainedPopup, vTestId } from '@kalka/vue'

import { menuItem, useMenuUI } from '@/components/ui/menu/menu'

import type { MenuAction, MenuActionGroup } from './actions'

/**
 * A menu described as data: the owner lists the actions and puts the `DropdownMenuTrigger` that
 * opens them in the default slot. Groups left without actions are skipped.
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
const classes = useMenuUI({ content: width })
const shown = computed(() => groups.filter((group) => group.actions.length > 0))

/** An icon sits right beside its label; a shortcut is pushed to the far edge, well clear of it. */
const rowClass = menuItem({ justify: 'start' })
const shortcutClass = `ml-auto pl-10 ${classes.shortcut}`
</script>

<template>
  <DropdownMenuRoot v-model:open="open" :modal="modal">
    <slot />
    <DropdownMenuPortal v-if="portalActive">
      <DropdownMenuContent
        side="bottom"
        :align="align"
        :side-offset="4"
        :class="classes.content"
        @close-auto-focus="emit('closeAutoFocus', $event)"
      >
        <template v-for="(group, index) in shown" :key="index">
          <DropdownMenuSeparator v-if="index > 0" :class="classes.separator" />
          <DropdownMenuLabel v-if="group.heading" :class="classes.label">
            {{ group.heading }}
          </DropdownMenuLabel>
          <DropdownMenuItem
            v-for="action in group.actions"
            :key="action.id"
            v-test-id="action.id"
            :disabled="action.disabled"
            :class="rowClass"
            @select="action.run()"
          >
            <slot name="icon" :action="action">
              <component :is="action.icon" v-if="action.icon" :class="classes.icon" />
            </slot>
            <span>{{ action.label }}</span>
            <span v-if="action.shortcut !== undefined" :class="shortcutClass">
              {{ action.shortcut }}
            </span>
            <span v-if="action.checked" class="ml-auto pl-8">
              <icon-hugeicons-check class="size-3.5" />
            </span>
          </DropdownMenuItem>
        </template>
      </DropdownMenuContent>
    </DropdownMenuPortal>
  </DropdownMenuRoot>
</template>
