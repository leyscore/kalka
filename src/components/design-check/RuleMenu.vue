<script setup lang="ts">
import { DropdownMenuItem } from 'reka-ui'

import { useDesignCheckMessages } from '@kalka/vue'

import IconButton from '@/components/ui/button/IconButton.vue'
import ButtonMenu from '@/components/ui/menu/ButtonMenu.vue'
import { menuItem } from '@/components/ui/menu/menu'

/** What can be done with a rule itself, from its header in the Lint panel. */
const open = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{ turnOff: [] }>()

const messages = useDesignCheckMessages()
const item = menuItem({ justify: 'start' })
</script>

<template>
  <ButtonMenu v-model:open="open" :modal="false" :ui="{ content: 'min-w-40' }">
    <template #trigger>
      <IconButton :label="messages.ruleActions" size="xs">
        <icon-hugeicons-ellipsis class="size-3.5" />
      </IconButton>
    </template>
    <DropdownMenuItem :class="item" @select="emit('turnOff')">
      <icon-hugeicons-eye-off aria-hidden="true" class="size-3.5 text-muted" />
      {{ messages.turnOffRule }}
    </DropdownMenuItem>
  </ButtonMenu>
</template>
