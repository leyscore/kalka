<script setup lang="ts">
import { DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator } from 'reka-ui'
import { computed, type VNode } from 'vue'

import { vTestId } from '@kalka/vue'

import { menuItem, useMenuUI } from '@/components/ui/menu/menu'
import SubMenu from '@/components/ui/menu/SubMenu.vue'

import type { MenuAction, MenuActionGroup } from './rows'

/**
 * The rows of a menu described as data, whatever opened it: a button, a right click or another
 * row. Groups left without actions are skipped.
 */
const { groups, panel } = defineProps<{
  groups: readonly MenuActionGroup[]
  /** The classes of the menu the rows are in, which the ones they open share. */
  panel?: string
}>()
defineSlots<{ icon?(props: { action: MenuAction }): VNode[] }>()

const shown = computed(() => groups.filter(({ actions }) => actions.length > 0))
const classes = useMenuUI()

/** An icon sits right beside its label; a shortcut is pushed to the far edge, well clear of it. */
const plain = menuItem({ justify: 'start' })
const danger = menuItem({ justify: 'start', class: 'text-error' })
const shortcut = `ml-auto pl-10 ${classes.shortcut}`
</script>

<template>
  <template v-for="({ heading, actions }, index) in shown" :key="index">
    <DropdownMenuSeparator v-if="index > 0" :class="classes.separator" />
    <DropdownMenuLabel v-if="heading" :class="classes.label">{{ heading }}</DropdownMenuLabel>
    <template v-for="action in actions" :key="action.id">
      <SubMenu
        v-if="action.sub"
        :label="action.label"
        :data-test-id="action.id"
        :disabled="action.disabled"
        :row="plain"
        :panel="panel ?? classes.content"
      >
        <template #lead
          ><component :is="action.icon" v-if="action.icon" :class="classes.icon"
        /></template>
        <MenuRows :groups="action.sub" :panel="panel" />
      </SubMenu>
      <DropdownMenuItem
        v-else
        v-test-id="action.id"
        :disabled="action.disabled"
        :class="action.danger ? danger : plain"
        @select="action.run?.()"
      >
        <slot name="icon" :action="action">
          <component :is="action.icon" v-if="action.icon" :class="classes.icon" />
        </slot>
        <span>{{ action.label }}</span>
        <span v-if="action.shortcut !== undefined" :class="shortcut">{{ action.shortcut }}</span>
        <span v-if="action.checked" class="ml-auto pl-8">
          <icon-hugeicons-check class="size-3.5" />
        </span>
        <span v-if="action.external" class="ml-auto pl-6">
          <icon-hugeicons-square-arrow-out-up-right :class="classes.icon" />
        </span>
      </DropdownMenuItem>
    </template>
  </template>
</template>
