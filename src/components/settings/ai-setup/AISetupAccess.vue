<script setup lang="ts">
import { ref } from 'vue'

import { useAIMessages } from '@kalka/vue'

import {
  ONBOARDING_AGENTS,
  ONBOARDING_API_PROVIDERS,
  ONBOARDING_MORE_API_PROVIDERS,
  ONBOARDING_SERVER_PROVIDER,
  type OnboardingAccess
} from '@/app/ai/models/settings/onboarding/plan'
import SettingsLink from '@/components/settings/layout/SettingsLink.vue'
import AppCollapsible from '@/components/ui/collapsible/AppCollapsible.vue'
import AppAlert from '@/components/ui/feedback/AppAlert.vue'
import { DESKTOP_DOWNLOAD_URL } from '@/constants'
import { aiSetupAccess } from '@/theme/settings/ai-setup'

import AISetupWays from './AISetupWays.vue'

/** Asks what the person already has: agents, accounts, a server. */
const { agentsAvailable } = defineProps<{ agentsAvailable: boolean }>()
const access = defineModel<OnboardingAccess[]>({ required: true })
const ai = useAIMessages()
const ui = aiSetupAccess()
/** Unfolded from the start for someone who has one of these. */
const showMore = ref(ONBOARDING_MORE_API_PROVIDERS.some((way) => access.value.includes(way)))
</script>

<template>
  <section :class="ui.group()">
    <h3 :class="ui.title()">{{ ai.aiSetupAccessAgents }}</h3>
    <AppAlert v-if="!agentsAvailable" :heading="ai.aiSetupAccessAgentsDesktop">
      <template #actions>
        <SettingsLink :href="DESKTOP_DOWNLOAD_URL">{{ ai.aiSetupGetDesktop }}</SettingsLink>
      </template>
    </AppAlert>
    <template v-else>
      <p :class="ui.words()">{{ ai.aiSetupAccessAgentsDescription }}</p>
      <AISetupWays v-model="access" :ways="ONBOARDING_AGENTS" />
    </template>
  </section>
  <section :class="ui.group()">
    <h3 :class="ui.title()">{{ ai.aiSetupAccessAPI }}</h3>
    <AISetupWays v-model="access" :ways="ONBOARDING_API_PROVIDERS" />
    <AppCollapsible
      v-model:open="showMore"
      :ui="{ trigger: ui.more() }"
      :label="ai.aiSetupAccessMore"
    >
      <div :class="ui.moreCards()">
        <AISetupWays v-model="access" :ways="ONBOARDING_MORE_API_PROVIDERS" />
      </div>
    </AppCollapsible>
  </section>
  <section :class="ui.group()">
    <AISetupWays
      v-model="access"
      :ways="[ONBOARDING_SERVER_PROVIDER]"
      :label="ai.aiSetupAccessServer"
      :description="ai.aiSetupAccessServerDescription"
    />
  </section>
</template>
