<script setup lang="ts">
import { computed } from 'vue'
import IconMic from '~icons/hugeicons/mic-01'

import { useBriefMessages } from '@kalka/vue'

import { briefSession, cancelBrief, startBrief, stopBrief } from '@/app/brief/walkthrough'
import { useEditorStore } from '@/app/editor/active-store'
import ToolButton from '@/components/Toolbar/ToolButton.vue'
import type { ToolbarUI } from '@/components/Toolbar/types'
import Tip from '@/components/ui/overlay/Tip.vue'

/** Brief in the toolbar: records a walkthrough, and finishes it when pressed again. */
const { ui } = defineProps<{ ui?: ToolbarUI }>()
const store = useEditorStore()
const messages = useBriefMessages()
const session = briefSession()
const active = computed(() => session.value?.store === store)

function toggle() {
  const current = session.value
  if (!current) {
    void startBrief(store)
    return
  }
  if (current.store !== store) return
  if (current.phase === 'recording') void stopBrief()
  else if (current.phase !== 'review' && current.phase !== 'transcribing') cancelBrief()
}
</script>

<template>
  <Tip :label="messages.recordBriefHint">
    <ToolButton
      data-slot="brief-tool"
      data-test-id="toolbar-brief"
      :icon="IconMic"
      :label="messages.recordBrief"
      :active="active"
      :ui="ui"
      @click="toggle"
    />
  </Tip>
</template>
