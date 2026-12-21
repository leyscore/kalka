<script setup lang="ts">
import { computed } from 'vue'

import { useAIMessages } from '@kalka/vue'

import { useActiveEditorStoreRef } from '@/app/editor/active-store'
import { followWorkingAgents } from '@/app/presence/registry'
import { appPreferences } from '@/app/settings/preferences/store'
import IconButton from '@/components/ui/button/IconButton.vue'
import { slotClasses } from '@/components/ui/styles'
import { chatHeaderTheme } from '@/theme/chat/history'

/** Whether the view follows our AI agents while they work, from the chat's header. */
const t = useAIMessages()
const classes = slotClasses(chatHeaderTheme())
const editor = useActiveEditorStoreRef()
const following = computed({
  get: () => appPreferences.value.chat.followAgents,
  set: (follows) => {
    appPreferences.value.chat.followAgents = follows
    if (follows && editor.value) followWorkingAgents(editor.value)
  }
})
</script>

<template>
  <IconButton
    data-test-id="chat-follow-agents"
    size="sm"
    :active="following"
    :label="following ? t.stopFollowingAgents : t.followAgents"
    @click="following = !following"
  >
    <icon-hugeicons-view :class="classes.icon" />
  </IconButton>
</template>
