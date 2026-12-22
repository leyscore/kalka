<script setup lang="ts">
import {
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuPortal,
  DropdownMenuRoot,
  DropdownMenuTrigger
} from 'reka-ui'

import { useDesignCheckMessages } from '@kalka/vue'

import IconButton from '@/components/ui/button/IconButton.vue'
import { menuItem, useMenuUI } from '@/components/ui/menu/menu'

/** What can be done with a rule itself, from its header in the Lint panel. */
const open = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{ turnOff: [] }>()

const messages = useDesignCheckMessages()
const surface = useMenuUI({ content: 'min-w-40' }).content
const item = menuItem({ justify: 'start' })
</script>

<template>
  <DropdownMenuRoot v-model:open="open" :modal="false">
    <DropdownMenuTrigger as-child>
      <IconButton :label="messages.ruleActions" size="xs">
        <icon-hugeicons-ellipsis class="size-3.5" />
      </IconButton>
    </DropdownMenuTrigger>
    <DropdownMenuPortal>
      <DropdownMenuContent align="end" side="bottom" :side-offset="4" :class="surface">
        <DropdownMenuItem :class="item" @select="emit('turnOff')">
          <icon-hugeicons-eye-off aria-hidden="true" class="size-3.5 text-muted" />
          {{ messages.turnOffRule }}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenuPortal>
  </DropdownMenuRoot>
</template>
