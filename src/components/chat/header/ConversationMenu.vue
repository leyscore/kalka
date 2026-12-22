<script setup lang="ts">
import {
  DropdownMenuCheckboxItem as MenuToggle,
  DropdownMenuContent as MenuContent,
  DropdownMenuItem as MenuItem,
  DropdownMenuItemIndicator as MenuIndicator,
  DropdownMenuPortal as MenuPortal,
  DropdownMenuRoot as MenuRoot,
  DropdownMenuSeparator as MenuSeparator,
  DropdownMenuTrigger as MenuTrigger
} from 'reka-ui'
import { computed } from 'vue'

import { useAIMessages } from '@kalka/vue'

import { useActiveEditorStoreRef } from '@/app/editor/active-store'
import { followWorkingAgents } from '@/app/presence/registry'
import { appPreferences } from '@/app/settings/preferences/store'
import IconButton from '@/components/ui/button/IconButton.vue'
import { menuItem, useMenuUI } from '@/components/ui/menu/menu'

/** What is done now and then: follow the agents on the canvas, and manage the conversation. */
const {
  disabled = false,
  keepFocus = false,
  named,
  saved = false
} = defineProps<{
  disabled?: boolean
  /** Something the menu opened took the focus, so closing does not hand it back to the trigger. */
  keepFocus?: boolean
  /** The conversation on screen is kept, so it can be renamed, exported or deleted. */
  saved?: boolean
  /** The agent the person added whose conversation it is, which can leave. */
  named?: string
}>()
const emit = defineEmits<{ rename: []; saveTrace: []; delete: []; leave: [] }>()

const t = useAIMessages()
const menu = useMenuUI({ content: 'min-w-56' })
const row = menuItem({ justify: 'start', class: 'gap-2.5' })
const editor = useActiveEditorStoreRef()
/** Whether the view follows our AI agents while they work. */
const following = computed({
  get: () => appPreferences.value.chat.followAgents,
  set: (follows) => {
    appPreferences.value.chat.followAgents = follows
    if (follows && editor.value) followWorkingAgents(editor.value)
  }
})

function returnFocus(event: Event) {
  if (keepFocus) event.preventDefault()
}
</script>

<template>
  <MenuRoot>
    <MenuTrigger as-child>
      <IconButton size="sm" :label="t.chatActions" :disabled="disabled">
        <icon-hugeicons-ellipsis class="size-4" />
      </IconButton>
    </MenuTrigger>
    <MenuPortal>
      <MenuContent
        :class="menu.content"
        :side-offset="6"
        align="end"
        @close-auto-focus="returnFocus"
      >
        <MenuToggle v-model="following" :class="row" data-test-id="chat-follow-agents">
          <icon-hugeicons-view :class="menu.icon" aria-hidden="true" />
          <span class="flex-1">{{ t.followAgents }}</span>
          <MenuIndicator><icon-hugeicons-tick-02 class="size-3.5 text-link" /></MenuIndicator>
        </MenuToggle>
        <template v-if="saved || named">
          <MenuSeparator :class="menu.separator" />
          <MenuItem
            v-if="named"
            :class="row"
            data-test-id="chat-card-leave"
            @select="emit('leave')"
          >
            <icon-hugeicons-user-remove-01 :class="menu.icon" aria-hidden="true" />
            {{ t.agentLeaves({ agent: named }) }}
          </MenuItem>
          <template v-else>
            <MenuItem :class="row" @select="emit('rename')">
              <icon-hugeicons-edit-02 :class="menu.icon" aria-hidden="true" />
              {{ t.renameChat }}
            </MenuItem>
            <MenuItem :class="row" @select="emit('saveTrace')">
              <icon-hugeicons-download-01 :class="menu.icon" aria-hidden="true" />
              {{ t.saveChatTrace }}
            </MenuItem>
            <MenuItem :class="row" @select="emit('delete')">
              <icon-hugeicons-delete-02 :class="menu.icon" aria-hidden="true" />
              {{ t.deleteChat }}
            </MenuItem>
          </template>
        </template>
      </MenuContent>
    </MenuPortal>
  </MenuRoot>
</template>
