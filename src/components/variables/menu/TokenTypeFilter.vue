<script setup lang="ts">
import { without } from 'es-toolkit/array'
import { DropdownMenuCheckboxItem, DropdownMenuItemIndicator } from 'reka-ui'

import type { VariableType } from '@kalka/scene-graph'
import { useI18n } from '@kalka/vue'

import IconButton from '@/components/ui/button/IconButton.vue'
import ButtonMenu from '@/components/ui/menu/ButtonMenu.vue'
import { TOKEN_TYPE_ORDER, TOKEN_TYPES } from '@/components/variables/token-types'
import { useTokensPanel } from '@/components/variables/useTokensPanel'

/** Narrows the list to some types of variables. It stays open, so several can be checked. */
const { variables: messages, variableTypes: names } = useI18n()
const { types } = useTokensPanel().filter

function check(type: VariableType, checked: boolean) {
  const others = without(types.value, type)
  types.value = checked ? [...others, type] : others
}
</script>

<template>
  <ButtonMenu :ui="{ content: 'w-44', item: 'justify-start gap-2' }">
    <template #trigger>
      <IconButton
        data-test-id="variables-type-filter"
        size="sm"
        :label="messages.filterByType"
        :active="types.length > 0"
      >
        <icon-hugeicons-list-filter class="size-4" />
      </IconButton>
    </template>
    <template #default="{ classes }">
      <DropdownMenuCheckboxItem
        v-for="type in TOKEN_TYPE_ORDER"
        :key="type"
        :class="classes.item"
        :model-value="types.includes(type)"
        @update:model-value="check(type, $event)"
        @select.prevent
      >
        <component :is="TOKEN_TYPES[type].icon" :class="classes.icon" />
        <span class="flex-1">{{ names[TOKEN_TYPES[type].label] }}</span>
        <DropdownMenuItemIndicator>
          <icon-hugeicons-check :class="classes.icon" />
        </DropdownMenuItemIndicator>
      </DropdownMenuCheckboxItem>
    </template>
  </ButtonMenu>
</template>
