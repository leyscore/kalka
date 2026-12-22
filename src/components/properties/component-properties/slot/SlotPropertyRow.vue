<script setup lang="ts">
import { DropdownMenuTrigger } from 'reka-ui'
import { computed } from 'vue'
import IconDelete from '~icons/hugeicons/delete-02'
import IconReset from '~icons/hugeicons/rotate-ccw'

import { usePanelMessages, type SlotInstanceOption, type SlotPropertyControl } from '@kalka/vue'

import ActionMenu from '@/components/properties/panel/ActionMenu.vue'
import type { MenuAction } from '@/components/properties/panel/actions'
import IconButton from '@/components/ui/button/IconButton.vue'
import PanelFieldGroup from '@/components/ui/panel/PanelFieldGroup.vue'
import { panelFieldBase } from '@/theme/panel/field'

import AddInstancesPopover from './AddInstancesPopover.vue'
import SlotLimitsPopover from './SlotLimitsPopover.vue'

/** A slot of the selected instance: how much is in it, whose content it is, and its limits. */
const { options, slot } = defineProps<{
  slot: Omit<SlotPropertyControl, 'id' | 'frameId' | 'offendingIds'>
  /** Components the slot can take. */
  options: SlotInstanceOption[]
}>()
const emit = defineEmits<{ add: [id: string]; clear: []; reset: []; selectLayers: [] }>()
defineSlots<{ thumbnail?(props: { id: string }): unknown }>()
const panels = usePanelMessages()

const actions = computed((): MenuAction[] => [
  {
    id: 'reset',
    icon: IconReset,
    label: panels.value.resetSlot,
    disabled: !slot.modified,
    run: () => emit('reset')
  },
  {
    id: 'clear',
    icon: IconDelete,
    label: panels.value.deleteSlotContents,
    disabled: slot.itemCount === 0,
    run: () => emit('clear')
  }
])
</script>

<template>
  <PanelFieldGroup :label="slot.name">
    <div :data-property="`slot-${slot.name}`" class="flex items-center gap-1">
      <div
        :data-modified="slot.modified || undefined"
        :class="[panelFieldBase, 'group/slot flex flex-1 items-center gap-1.5 px-2 text-xs']"
      >
        <icon-hugeicons-square-dashed class="size-3.5 shrink-0 text-slot" />
        <span class="truncate text-muted group-data-[modified]/slot:text-surface">
          {{ panels[slot.modified ? 'slotModified' : 'slotDefault'] }}
        </span>
        <span class="ml-auto shrink-0 text-[11px] text-muted">
          {{ panels.slotItemCount(slot.itemCount) }}
        </span>
      </div>
      <AddInstancesPopover
        :preferred-only="slot.preferredOnly"
        :options="options"
        @add="(id) => emit('add', id)"
      >
        <template v-if="$slots.thumbnail" #thumbnail="{ id }">
          <slot name="thumbnail" :id="id" />
        </template>
      </AddInstancesPopover>
      <ActionMenu :groups="[{ actions }]" width="min-w-40">
        <DropdownMenuTrigger as-child>
          <IconButton :label="panels.slotActions({ name: slot.name })">
            <icon-hugeicons-ellipsis class="size-3.5" />
          </IconButton>
        </DropdownMenuTrigger>
      </ActionMenu>
    </div>
    <div v-if="slot.limits.length" class="flex">
      <SlotLimitsPopover :limits="slot.limits" @select-layers="emit('selectLayers')" />
    </div>
  </PanelFieldGroup>
</template>
