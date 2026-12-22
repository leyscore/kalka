<script setup lang="ts">
import type { LayerNode } from '@kalka/vue'

import LayerRenameRow from '@/components/layers/LayerRenameRow.vue'
import LayerRow, { type LayerRowProps } from '@/components/layers/LayerRow.vue'

const { adjacent = false } = defineProps<{ adjacent?: boolean }>()

type State = Omit<LayerRowProps, 'layer' | 'level'> & { look?: Partial<LayerNode> }

/** The states a row can be in, each named after the layer that shows it. */
const states: Record<string, State> = {
  Normal: { expanded: true },
  'Own error': { issue: { severity: 'error', count: 2, own: true } },
  'Selected own warning': {
    selected: true,
    focused: true,
    issue: { severity: 'warning', count: 1, own: true }
  },
  'Contains error': { issue: { severity: 'error', count: 0, own: false } },
  'Selected focused': { selected: true, focused: true },
  'Hover neighbor': {},
  'Selected unfocused': { selected: true },
  Hidden: { look: { visible: false } },
  'Selected hidden': { selected: true, focused: true, look: { visible: false } },
  Locked: { look: { locked: true } },
  Slot: { look: { type: 'FRAME', layoutMode: 'VERTICAL', slot: true } },
  Component: { look: { type: 'COMPONENT' } },
  'With a class': { element: '.headline' },
  'With a tag': { element: 'section' },
  Dragging: { dragging: true },
  'Child drop': { drop: 'child' },
  'Drop above': { drop: 'above' },
  'Drop below': { drop: 'below' }
}

function layer(name: string, look: Partial<LayerNode> = {}): LayerNode {
  const plain = { visible: true, locked: false } as const
  return { id: name, name, type: 'RECTANGLE', layoutMode: 'NONE', ...plain, ...look }
}

const edit = {
  commit: () => undefined,
  onKeydown: () => undefined,
  focusInput: async (field: HTMLInputElement | null) => field?.focus()
}
</script>

<template>
  <div class="w-72 rounded-lg border border-border bg-panel p-2 shadow-lg">
    <h2 class="mb-2 text-2xs font-semibold text-muted">Layer Tree states</h2>
    <div :data-adjacent="adjacent || undefined" class="flex flex-col gap-1 data-adjacent:gap-0">
      <LayerRow
        v-for="({ look, ...state }, name) in states"
        :key="name"
        v-bind="state"
        :layer="layer(name, look)"
        :level="1"
        foldable
      />
      <LayerRenameRow :layer="layer('Rename')" :level="1" :edit />
    </div>
  </div>
</template>
