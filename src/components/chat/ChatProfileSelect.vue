<script setup lang="ts">
import { ref } from 'vue'

import { useAIMessages, useCommonMessages } from '@kalka/vue'

import { openSettings } from '@/app/settings/open'
import AgentCreature from '@/components/chat/AgentCreature.vue'
import EffortList from '@/components/chat/models/EffortList.vue'
import ModelList from '@/components/chat/models/ModelList.vue'
import { useAnswerers } from '@/components/chat/models/useAnswerers'
import { useEfforts } from '@/components/chat/models/useEfforts'
import AppButton from '@/components/ui/button/AppButton.vue'
import AppPopover from '@/components/ui/overlay/AppPopover.vue'
import { usePopoverUI } from '@/components/ui/overlay/popover'
import { slotClasses } from '@/components/ui/styles'
import { chatModelMenuTheme, chatProfileTheme } from '@/theme/chat/profile'

/**
 * Who answers in this conversation: the model and how hard it thinks, whether Kalka runs it or
 * an agent such as Claude Code does. `seed` and `color` draw the creature of the agent that
 * answers now.
 */
const { color, seed } = defineProps<{ seed: string; color: string }>()

const t = useAIMessages()
const common = useCommonMessages()
const classes = slotClasses(chatProfileTheme())
const menu = slotClasses(chatModelMenuTheme())
const surface = usePopoverUI({ content: menu.menu }).content
const { currentName } = useAnswerers()
const { effort, effortName, efforts } = useEfforts()
const open = ref(false)

function manage() {
  open.value = false
  openSettings('ai')
}
</script>

<template>
  <AppPopover
    v-model:open="open"
    side="top"
    align="start"
    :collision-padding="8"
    :offset="6"
    :surface="surface"
    :aria-label="t.selectDesignModel"
    data-test-id="chat-model-menu"
  >
    <template #trigger>
      <button
        type="button"
        data-test-id="chat-profile-selector"
        :class="classes.trigger"
        :aria-label="t.selectDesignModel"
      >
        <span :class="classes.triggerTile">
          <AgentCreature :seed="seed" :class="classes.triggerCreature" :style="{ color }" />
        </span>
        <span :class="classes.triggerName">{{ currentName }}</span>
        <span v-if="effort !== 'default'" :class="classes.triggerMeta">{{ effortName }}</span>
        <icon-hugeicons-chevron-down :class="classes.triggerChevron" />
      </button>
    </template>
    <div :class="menu.columns">
      <ModelList />
      <EffortList v-if="efforts.length > 1" v-model="effort" :efforts="efforts" />
    </div>
    <div :class="menu.footer">
      <span :class="menu.keys" aria-hidden="true">
        <span><kbd :class="menu.key">↑↓</kbd> {{ t.menuMove }}</span>
        <span><kbd :class="menu.key">↵</kbd> {{ t.menuChoose }}</span>
        <span><kbd :class="menu.key">esc</kbd> {{ common.close }}</span>
      </span>
      <AppButton :class="menu.manage" @click="manage">{{ t.manageModelsAndRoles }}</AppButton>
    </div>
  </AppPopover>
</template>
