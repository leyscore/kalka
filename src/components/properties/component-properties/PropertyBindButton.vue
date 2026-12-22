<script setup lang="ts">
import { DropdownMenuTrigger } from 'reka-ui'
import { computed } from 'vue'
import IconPlus from '~icons/hugeicons/plus'

import { usePanelMessages } from '@kalka/vue'

import ActionMenu from '@/components/properties/panel/ActionMenu.vue'
import type { MenuActionGroup } from '@/components/properties/panel/actions'
import IconButton from '@/components/ui/button/IconButton.vue'

import PropertyTypeIcon from './PropertyTypeIcon.vue'
import { usePropertyBinding, type BindableField } from './usePropertyBinding'

/** Links a field to a new property of the component, or to one it already has. */
const { field } = defineProps<{ field: BindableField }>()
const { available, bind, compatible, create, definition, editable, fieldLabel } =
  usePropertyBinding(field)
const panels = usePanelMessages()

const groups = computed((): MenuActionGroup[] => [
  {
    actions: [
      {
        id: 'create',
        icon: IconPlus,
        label: panels.value.createComponentProperty,
        run: create
      }
    ]
  },
  {
    heading: panels.value.properties,
    actions: compatible.value.map(({ id, name }) => ({ id, label: name, run: () => bind(id) }))
  }
])
const kindOf = (id: string) => compatible.value.find((property) => property.id === id)?.type
</script>

<template>
  <ActionMenu v-if="available && !definition" :groups="groups" width="min-w-44">
    <DropdownMenuTrigger as-child>
      <IconButton
        :data-property-bind="field"
        :disabled="!editable"
        :label="panels.applyComponentProperty({ field: fieldLabel })"
      >
        <icon-hugeicons-link class="size-3.5" />
      </IconButton>
    </DropdownMenuTrigger>
    <template #icon="{ action }">
      <component :is="action.icon" v-if="action.icon" class="size-3 text-muted" />
      <PropertyTypeIcon v-else :kind="kindOf(action.id) ?? 'TEXT'" />
    </template>
  </ActionMenu>
</template>
