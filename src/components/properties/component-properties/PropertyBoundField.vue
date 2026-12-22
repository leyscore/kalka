<script setup lang="ts">
import { DropdownMenuTrigger } from 'reka-ui'
import { computed } from 'vue'
import IconCrosshair from '~icons/hugeicons/crosshair'
import IconUnlink from '~icons/hugeicons/unlink-01'

import { usePanelMessages } from '@kalka/vue'

import ActionMenu from '@/components/properties/panel/ActionMenu.vue'
import type { MenuAction } from '@/components/properties/panel/actions'
import IconButton from '@/components/ui/button/IconButton.vue'
import PanelFieldGroup from '@/components/ui/panel/PanelFieldGroup.vue'

import PropertyTypeIcon from './PropertyTypeIcon.vue'
import { usePropertyBinding, type BindableField } from './usePropertyBinding'

/**
 * Stands in for a field that follows a component property: the property's name, with ways to go
 * to it and to unlink it. `compact` keeps only the name, which then opens those as a menu.
 */
const {
  compact = false,
  field,
  label
} = defineProps<{ field: BindableField; label?: string; compact?: boolean }>()

const { available, bind, definition, editable, fieldLabel, goToProperty } =
  usePropertyBinding(field)
const panels = usePanelMessages()

const property = computed(() => (available.value ? definition.value : undefined))
const actions = computed((): (MenuAction & { icon: typeof IconUnlink })[] => [
  {
    id: 'go-to',
    icon: IconCrosshair,
    label: panels.value.goToComponentProperty,
    run: goToProperty
  },
  {
    id: 'unlink',
    icon: IconUnlink,
    label: panels.value.detachComponentProperty,
    disabled: !editable.value,
    run: () => bind(null)
  }
])

const CHIP =
  'flex h-7 min-w-0 items-center gap-1.5 rounded bg-component/15 px-2 text-xs text-component'
</script>

<template>
  <template v-if="property">
    <ActionMenu v-if="compact" :groups="[{ actions }]" width="min-w-40">
      <DropdownMenuTrigger as-child>
        <button
          type="button"
          :aria-label="`${fieldLabel}: ${property.name}`"
          :class="[CHIP, 'max-w-40']"
          :data-property-bound="field"
        >
          <PropertyTypeIcon class="!text-component" :kind="property.type" />
          <span class="truncate">{{ property.name }}</span>
        </button>
      </DropdownMenuTrigger>
    </ActionMenu>
    <PanelFieldGroup v-else class="mb-1.5" :label="label ?? fieldLabel">
      <div :data-property-bound="field" class="flex min-w-0 flex-1 items-center gap-1">
        <span :class="[CHIP, 'flex-1']">
          <PropertyTypeIcon class="!text-component" :kind="property.type" />
          <span class="truncate">{{ property.name }}</span>
        </span>
        <IconButton
          v-for="action in actions"
          :key="action.id"
          :disabled="action.disabled"
          :label="action.label"
          @click="action.run()"
        >
          <component :is="action.icon" class="size-3.5" />
        </IconButton>
      </div>
    </PanelFieldGroup>
  </template>
</template>
