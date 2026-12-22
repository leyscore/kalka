<script setup lang="ts">
import { computed } from 'vue'

import { useAIMessages, useCommonMessages } from '@kalka/vue'

import type { OnboardingConnectionState } from '@/app/ai/models/settings/onboarding/connections'
import type { OnboardingSignInStatus } from '@/app/ai/models/settings/onboarding/sign-in'
import AppButton from '@/components/ui/button/AppButton.vue'
import AppAlert from '@/components/ui/feedback/AppAlert.vue'
import { aiSetupSignIn } from '@/theme/settings/ai-setup'

/** OpenRouter gives a key to whoever signs in there. Pasting one stays possible underneath. */
const {
  account,
  status = 'idle',
  disabled = false
} = defineProps<{
  /** Who signed in, once that is done. */
  account: OnboardingConnectionState['account']
  status?: OnboardingSignInStatus
  disabled?: boolean
}>()
const emit = defineEmits<{ signIn: []; reopen: []; cancel: []; signOut: [] }>()
const ai = useAIMessages()
const common = useCommonMessages()
const ui = aiSetupSignIn()

const progress = computed(() => {
  if (status === 'waiting') return ai.value.aiSetupOpenRouterWaiting
  return status === 'verifying' ? ai.value.aiSetupOpenRouterVerifying : null
})
const failure = computed(() => {
  const say = ai.value
  switch (status) {
    case 'failed':
      return say.aiSetupOpenRouterFailed
    case 'expired':
      return say.aiSetupOpenRouterExpired
    case 'cancelled':
      return say.aiSetupOpenRouterCancelled
    case 'blocked':
      return say.aiSetupOpenRouterBlocked
    default:
      return null
  }
})
</script>

<template>
  <template v-if="account">
    <div :class="ui.root()" data-slot="signed-in">
      <p :class="ui.status()" role="status">
        <icon-hugeicons-circle-check :class="ui.done()" aria-hidden="true" />
        <span>
          {{ ai.aiSetupOpenRouterSignedInTitle }}
          <span v-if="account.label" :class="ui.account()">
            {{ ai.aiSetupOpenRouterKeyLabel({ label: account.label }) }}
          </span>
        </span>
      </p>
      <AppButton size="xs" @click="emit('signOut')">{{ ai.aiSetupOpenRouterChange }}</AppButton>
    </div>
    <AppAlert v-if="account.freeTier" tone="warning" :heading="ai.aiSetupOpenRouterNoCredits" />
  </template>
  <template v-else>
    <div v-if="progress" :class="ui.root()">
      <p :class="ui.status()" role="status">
        <icon-hugeicons-loading-03 :class="ui.waiting()" aria-hidden="true" />
        {{ progress }}
      </p>
      <div :class="ui.buttons()">
        <AppButton v-if="status === 'waiting'" variant="outline" size="xs" @click="emit('reopen')">
          {{ ai.aiSetupOpenRouterReopen }}
        </AppButton>
        <AppButton size="xs" @click="emit('cancel')">{{ common.cancel }}</AppButton>
      </div>
    </div>
    <AppButton
      v-else
      variant="solid"
      color="primary"
      class="self-start"
      :disabled="disabled"
      @click="emit('signIn')"
    >
      {{ ai.aiSetupOpenRouterSignIn }}
    </AppButton>
    <AppAlert v-if="failure" :heading="failure" tone="warning" />
    <p :class="ui.or()">{{ ai.aiSetupOpenRouterOrKey }}</p>
  </template>
</template>
