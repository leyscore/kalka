<script setup lang="ts">
import { ref } from 'vue'

import { useAIMessages } from '@kalka/vue'

import { openSettings } from '@/app/settings/open'
import AgentCreature from '@/components/chat/AgentCreature.vue'
import EffortList from '@/components/chat/models/EffortList.vue'
import ModelMenu from '@/components/chat/models/ModelMenu.vue'
import { useAnswerers } from '@/components/chat/models/useAnswerers'
import { useEfforts } from '@/components/chat/models/useEfforts'
import AppButton from '@/components/ui/button/AppButton.vue'
import { slotClasses } from '@/components/ui/styles'
import { chatProfileTheme } from '@/theme/chat/profile'

/**
 * Who answers in this conversation: the model and how hard it thinks, whether Kalka runs it or
 * an agent such as Claude Code does. `seed` and `color` draw the creature of the agent that
 * answers now.
 */
const { color, seed } = defineProps<{ seed: string; color: string }>()

const t = useAIMessages()
const classes = slotClasses(chatProfileTheme())
const { answerers, choose, current, currentName } = useAnswerers()
const { effort, effortName, efforts } = useEfforts()
const open = ref(false)

function manage() {
  open.value = false
  openSettings('ai')
}
</script>

<template>
  <ModelMenu
    v-model:open="open"
    side="top"
    data-test-id="chat-model-menu"
    :label="t.selectDesignModel"
    :lines="answerers"
    :chosen="current?.key"
    @choose="choose"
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
    <template v-if="efforts.length > 1" #beside>
      <EffortList v-model="effort" :efforts="efforts" />
    </template>
    <template #action>
      <AppButton :class="classes.manage" @click="manage">{{ t.manageModelsAndRoles }}</AppButton>
    </template>
  </ModelMenu>
</template>
