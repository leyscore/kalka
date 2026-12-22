<script setup lang="ts">
import { computed } from 'vue'

import { useAIMessages } from '@kalka/vue'

import { needsReconnect } from '@/app/ai/chat/failure'
import type { TeamAgent } from '@/app/ai/chat/team'
import { openSettings } from '@/app/settings/open'
import { failureText } from '@/components/chat/panel/failureText'
import AppButton from '@/components/ui/button/AppButton.vue'
import AppAlert from '@/components/ui/feedback/AppAlert.vue'
import { slotClasses } from '@/components/ui/styles'
import { chatPanelTheme } from '@/theme/chat/panel'

/** Why an added agent stopped, under its conversation until it is asked again. */
const { agent } = defineProps<{ agent: TeamAgent }>()

const t = useAIMessages()
const classes = slotClasses(chatPanelTheme())
const failure = computed(() => agent.failure.value)
/** The key or the model has to change before asking again can work. */
const inSettings = computed(
  () => needsReconnect(failure.value) || failure.value?.reason === 'model-not-found'
)
</script>

<template>
  <div v-if="failure" :class="classes.reconnect" data-test-id="teammate-failure">
    <AppAlert tone="error" :heading="failureText(t, failure.reason, agent.name)">
      <template #actions>
        <AppButton v-if="inSettings" variant="outline" size="xs" @click="openSettings('ai')">
          {{ t.openProviderSettingsAction }}
        </AppButton>
        <AppButton variant="outline" size="xs" @click="agent.chat.regenerate()">
          {{ t.retryRequest }}
        </AppButton>
      </template>
    </AppAlert>
  </div>
</template>
