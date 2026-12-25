<script setup lang="ts">
import { DropdownMenuTrigger } from 'reka-ui'
import { computed } from 'vue'
import IconBottom from '~icons/hugeicons/align-end-horizontal'
import IconRight from '~icons/hugeicons/align-end-vertical'
import IconMiddle from '~icons/hugeicons/align-horizontal-center'
import IconTop from '~icons/hugeicons/align-start-horizontal'
import IconLeft from '~icons/hugeicons/align-start-vertical'
import IconCenter from '~icons/hugeicons/align-vertical-center'

import { useI18n, useSelectionState } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import ActionMenu from '@/components/properties/panel/ActionMenu.vue'
import { useCommandActions } from '@/components/properties/panel/actions'
import IconButton from '@/components/ui/button/IconButton.vue'

type AlignAction = (axis: 'horizontal' | 'vertical', edge: 'min' | 'center' | 'max') => void

/**
 * Aligns the selection, or the selected vertices while editing a path. A component of its own,
 * with the align action as its only input, so moving or resizing a layer, which changes the
 * position fields beside it, does not redraw its buttons on every frame.
 */
const { align } = defineProps<{ align: AlignAction }>()

const store = useEditorStore()
const { panels } = useI18n()
const { selectedCount } = useSelectionState()

const directions = computed(() => {
  const p = panels.value
  return [
    {
      axis: 'horizontal' as const,
      places: [
        { edge: 'min' as const, label: p.alignLeft, icon: IconLeft },
        {
          edge: 'center' as const,
          label: p.alignCenterHorizontally,
          icon: IconCenter
        },
        { edge: 'max' as const, label: p.alignRight, icon: IconRight }
      ]
    },
    {
      axis: 'vertical' as const,
      places: [
        { edge: 'min' as const, label: p.alignTop, icon: IconTop },
        {
          edge: 'center' as const,
          label: p.alignCenterVertically,
          icon: IconMiddle
        },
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

/** Figma keeps distribute in the overflow beside the align buttons; it takes several layers. */
const distribute = useCommandActions({
  'align-more-distributeHorizontal': 'selection.distributeHorizontal',
  'align-more-distributeVertical': 'selection.distributeVertical'
})
</script>

<template>
  <div role="toolbar" class="mb-1.5 grid grid-cols-2 gap-1.5" :aria-label="panels.position">
    <div
      v-for="{ axis, places } in directions"
      :key="axis"
      class="flex h-7 min-w-0 items-center justify-around rounded-md bg-panel-field"
    >
      <IconButton
        v-for="{ edge, icon, label } in places"
        :key="edge"
        :label="label"
        size="xs"
        @click="alignTo(axis, edge)"
      >
        <component :is="icon" class="size-3.5" />
      </IconButton>
      <ActionMenu
        v-if="axis === 'vertical' && selectedCount > 1"
        width="min-w-56"
        :groups="[{ actions: distribute }]"
        :modal="false"
      >
        <DropdownMenuTrigger as-child>
          <IconButton :label="panels.alignMore" size="xs" data-test-id="align-more-trigger">
            <icon-hugeicons-more-horizontal class="size-3.5" />
          </IconButton>
        </DropdownMenuTrigger>
      </ActionMenu>
    </div>
  </div>
</template>
