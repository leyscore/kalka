<script setup lang="ts">
import {
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuPortal,
  DropdownMenuRoot,
  DropdownMenuTrigger
} from 'reka-ui'
import { computed } from 'vue'
import IconBottom from '~icons/hugeicons/align-end-horizontal'
import IconRight from '~icons/hugeicons/align-end-vertical'
import IconMiddle from '~icons/hugeicons/align-horizontal-center'
import IconTop from '~icons/hugeicons/align-start-horizontal'
import IconLeft from '~icons/hugeicons/align-start-vertical'
import IconCenter from '~icons/hugeicons/align-vertical-center'

import { editorCommandMetadata, formatShortcut, useEditorCommands, useI18n } from '@kalka/vue'
import type { EditorCommandId } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import IconButton from '@/components/ui/button/IconButton.vue'
import { menuItem, useMenuUI } from '@/components/ui/menu/menu'

type AlignAction = (axis: 'horizontal' | 'vertical', edge: 'min' | 'center' | 'max') => void

/**
 * Aligns the selection, or the selected vertices while editing a path. A component of its own,
 * with the align action as its only input, so moving or resizing a layer, which changes the
 * position fields beside it, does not redraw its buttons on every frame.
 */
const { align } = defineProps<{ align: AlignAction }>()

const store = useEditorStore()
const { panels } = useI18n()
const { getCommand, runCommand } = useEditorCommands()

const directions = computed(() => {
  const p = panels.value
  return [
    {
      axis: 'horizontal' as const,
      places: [
        { edge: 'min' as const, label: p.alignLeft, icon: IconLeft },
        { edge: 'center' as const, label: p.alignCenterHorizontally, icon: IconCenter },
        { edge: 'max' as const, label: p.alignRight, icon: IconRight }
      ]
    },
    {
      axis: 'vertical' as const,
      places: [
        { edge: 'min' as const, label: p.alignTop, icon: IconTop },
        { edge: 'center' as const, label: p.alignCenterVertically, icon: IconMiddle },
        { edge: 'max' as const, label: p.alignBottom, icon: IconBottom }
      ]
    }
  ]
})

const alignTo: AlignAction = (axis, edge) => {
  const path = store.state.nodeEditState
  // One vertex has nothing to line up with, so the whole path aligns instead.
  const byVertex = path !== null && path.selectedVertexIndices.size > 1
  if (byVertex) store.nodeEditAlignVertices(axis, edge)
  else align(axis, edge)
}

/** Figma keeps distribute in the overflow beside the align buttons. */
const DISTRIBUTE = {
  distributeHorizontal: 'selection.distributeHorizontal',
  distributeVertical: 'selection.distributeVertical'
} as const satisfies Record<string, EditorCommandId>
const menu = useMenuUI({ content: 'min-w-56' })
const row = menuItem({ justify: 'between' })
</script>

<template>
  <div role="toolbar" class="mb-1.5 flex justify-between" :aria-label="panels.position">
    <div v-for="{ axis, places } in directions" :key="axis" class="flex gap-0.5">
      <IconButton
        v-for="{ edge, icon, label } in places"
        :key="edge"
        :label="label"
        @click="alignTo(axis, edge)"
      >
        <component :is="icon" class="size-3.5" />
      </IconButton>
      <DropdownMenuRoot v-if="axis === 'vertical'" :modal="false">
        <DropdownMenuTrigger as-child>
          <IconButton :label="panels.alignMore" data-test-id="align-more-trigger">
            <icon-hugeicons-more-horizontal class="size-3.5" />
          </IconButton>
        </DropdownMenuTrigger>
        <DropdownMenuPortal>
          <DropdownMenuContent align="end" :side-offset="4" :class="menu.content">
            <DropdownMenuItem
              v-for="(command, name) in DISTRIBUTE"
              :key="name"
              :data-test-id="`align-more-${name}`"
              :disabled="!getCommand(command).enabled.value"
              :class="row"
              @select="runCommand(command)"
            >
              <span>{{ getCommand(command).label }}</span>
              <span class="ml-6 text-[11px] text-muted">
                {{ formatShortcut(editorCommandMetadata(command).shortcut) }}
              </span>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenuPortal>
      </DropdownMenuRoot>
    </div>
  </div>
</template>
