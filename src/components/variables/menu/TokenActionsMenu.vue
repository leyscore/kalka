<script lang="ts">
import type { Component } from 'vue'

export interface TokenAction {
  /** Tells it apart, `delete-mode`; tests find it as `variables-delete-mode`. */
  id: string
  label: string
  icon: Component
  run: () => void
  disabled?: boolean
  /** Deletes something: drawn in the color of errors. */
  danger?: boolean
  /** Set apart from the actions above it by a line. */
  apart?: boolean
}
</script>

<script setup lang="ts">
import { DropdownMenuItem, DropdownMenuSeparator } from 'reka-ui'

import { vTestId } from '@kalka/vue'

import IconButton from '@/components/ui/button/IconButton.vue'
import ButtonMenu from '@/components/ui/menu/ButtonMenu.vue'
import { menuItem } from '@/components/ui/menu/menu'

/** An icon button that opens a short menu of actions. The slot replaces its three dots. */
defineOptions({ inheritAttrs: false })
const {
  label,
  actions,
  width = 'w-44'
} = defineProps<{
  /** What the button is called, since it only shows an icon. */
  label: string
  actions: TokenAction[]
  width?: string
}>()

const item = 'justify-start gap-2'
const danger = menuItem({ class: `${item} text-error` })
</script>

<template>
  <ButtonMenu :ui="{ content: width, item }">
    <template #trigger>
      <IconButton v-bind="$attrs" :label="label">
        <slot><icon-hugeicons-ellipsis class="size-3.5" /></slot>
      </IconButton>
    </template>
    <template #default="{ classes }">
      <template v-for="action in actions" :key="action.id">
        <DropdownMenuSeparator v-if="action.apart" :class="classes.separator" />
        <DropdownMenuItem
          v-test-id="`variables-${action.id}`"
          :class="action.danger ? danger : classes.item"
          :disabled="action.disabled"
          @select="action.run"
        >
          <component :is="action.icon" :class="classes.icon" />
          {{ action.label }}
        </DropdownMenuItem>
      </template>
    </template>
  </ButtonMenu>
</template>
