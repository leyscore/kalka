<script setup lang="ts">
import {
  DropdownMenuContent as MenuContent,
  DropdownMenuItem as MenuItem,
  DropdownMenuPortal as MenuPortal,
  DropdownMenuRoot as MenuRoot,
  DropdownMenuTrigger as MenuTrigger
} from 'reka-ui'

import { useAIMessages } from '@kalka/vue'

import { menuItem, useMenuUI } from '@/components/ui/menu/menu'
import Tip from '@/components/ui/overlay/Tip.vue'
import { slotClasses } from '@/components/ui/styles'
import { chatHeaderTheme } from '@/theme/chat/history'

/** What can be done to the conversation on screen. */
const { disabled = false, keepFocus = false } = defineProps<{
  disabled?: boolean
  /** Something the menu opened took the focus, so closing does not hand it back to the trigger. */
  keepFocus?: boolean
}>()
const emit = defineEmits<{ rename: []; saveTrace: []; delete: [] }>()

const t = useAIMessages()
const header = slotClasses(chatHeaderTheme())
const menu = useMenuUI({ content: 'min-w-44' })
const row = menuItem({ justify: 'start' })

function returnFocus(event: Event) {
  if (keepFocus) event.preventDefault()
}
</script>

<template>
  <MenuRoot>
    <Tip :label="t.chatActions">
      <MenuTrigger :class="header.menuTrigger" :aria-label="t.chatActions" :disabled="disabled">
        <icon-hugeicons-ellipsis :class="header.icon" />
      </MenuTrigger>
    </Tip>
    <MenuPortal>
      <MenuContent
        :class="menu.content"
        :side-offset="6"
        align="end"
        @close-auto-focus="returnFocus"
      >
        <MenuItem :class="row" @select="emit('rename')">{{ t.renameChat }}</MenuItem>
        <MenuItem :class="row" @select="emit('saveTrace')">{{ t.saveChatTrace }}</MenuItem>
        <MenuItem :class="row" @select="emit('delete')">{{ t.deleteChat }}</MenuItem>
      </MenuContent>
    </MenuPortal>
  </MenuRoot>
</template>
