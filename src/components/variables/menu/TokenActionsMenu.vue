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
import {
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuPortal,
  DropdownMenuRoot,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from 'reka-ui'

import { vTestId } from '@kalka/vue'

import IconButton from '@/components/ui/button/IconButton.vue'
import { menuItem, useMenuUI } from '@/components/ui/menu/menu'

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
const classes = useMenuUI({ content: width, item })
const danger = menuItem({ class: `${item} text-error` })
</script>

<template>
  <DropdownMenuRoot>
    <DropdownMenuTrigger as-child>
      <IconButton v-bind="$attrs" :label="label">
        <slot><icon-hugeicons-ellipsis class="size-3.5" /></slot>
      </IconButton>
    </DropdownMenuTrigger>
    <DropdownMenuPortal>
      <DropdownMenuContent :class="classes.content" side="bottom" align="end" :side-offset="4">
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
      </DropdownMenuContent>
    </DropdownMenuPortal>
  </DropdownMenuRoot>
</template>
