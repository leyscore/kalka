<script setup lang="ts">
import { shallowRef } from 'vue'

import CommandPaletteRoot from '#vue/primitives/CommandPalette/CommandPaletteRoot.vue'
import type {
  CommandPaletteGroup,
  CommandPaletteItem,
  CommandPaletteUI
} from '#vue/primitives/CommandPalette/types'

const command = (id: string, label: string, key?: string): CommandPaletteItem => ({
  id,
  label,
  shortcut: key ? { keys: ['⌘', key] } : undefined
})

const groups: CommandPaletteGroup[] = [
  {
    id: 'file',
    label: 'File',
    items: [
      command('new', 'New document', 'N'),
      command('settings', 'Settings', ','),
      {
        ...command('export', 'Export selection'),
        children: [
          command('export-png', 'Export selection as PNG'),
          command('export-svg', 'Export selection as SVG')
        ]
      }
    ]
  },
  { id: 'edit', label: 'Edit', items: [command('undo', 'Undo', 'Z')] }
]

const labels = {
  paletteLabel: 'Command palette',
  searchLabel: 'Search commands',
  searchPlaceholder: 'Search commands…',
  empty: 'No commands found.',
  back: 'Back'
}

const ui: CommandPaletteUI = {
  root: 'w-[min(40rem,100%)] overflow-hidden rounded-xl border border-border bg-panel text-surface shadow-xl',
  search: 'h-12 w-full border-b border-border bg-transparent px-4 text-sm outline-none',
  content: 'max-h-96 overflow-y-auto p-2',
  label: 'px-2 py-1 text-[11px] text-muted',
  item: 'flex h-8 cursor-pointer items-center gap-2 rounded-md p-1 text-[13px] data-[highlighted]:bg-hover',
  itemIcon: 'flex size-6 shrink-0 items-center justify-center text-muted',
  itemLabel: 'min-w-0 flex-1 truncate',
  shortcut: 'flex items-center gap-1 text-xs text-muted',
  key: 'rounded border border-border bg-input px-1.5 py-1 font-mono leading-none'
}

const search = shallowRef('')
const chosen = shallowRef<CommandPaletteItem>()
</script>

<template>
  <div class="space-y-2">
    <CommandPaletteRoot v-model="search" :groups :labels :ui @select="chosen = $event" />
    <div v-if="chosen" role="status" aria-label="Last selection">{{ chosen.label }}</div>
  </div>
</template>
