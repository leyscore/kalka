<script setup lang="ts">
import { computed } from 'vue'

import { useAIMessages, useCommonMessages } from '@kalka/vue'

import type { OnboardingSignIn } from '@/app/ai/models/settings/onboarding/way'
import type { OpenRouterAccount } from '@/app/ai/providers/openrouter/api'
import AppButton from '@/components/ui/button/AppButton.vue'
import AppAlert from '@/components/ui/feedback/AppAlert.vue'
import { aiSetupSignIn } from '@/theme/settings/ai-setup'

/** OpenRouter gives a key to whoever signs in there. Pasting one stays possible underneath. */
const { account, signIn } = defineProps<{
  signIn: OnboardingSignIn
  /** Who signed in, once that is done. */
  account: OpenRouterAccount | null
  /** The setup is being saved. */
  busy?: boolean
}>()
const ai = useAIMessages()
const common = useCommonMessages()
const ui = aiSetupSignIn()

const progress = computed(() => {
  const { aiSetupOpenRouterWaiting: waiting, aiSetupOpenRouterVerifying: verifying } = ai.value
  return { waiting, verifying }[signIn.status as 'waiting' | 'verifying']
})
const failure = computed(() => {
  const say = ai.value
  switch (signIn.status) {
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
/** The account's own name for the key it gave. */
const keyName = computed(() => account?.label && ai.value.aiSetupOpenRouterKeyLabel(account))
</script>

<template>
  <template v-if="account">
    <div :class="ui.root()" data-slot="signed-in">
      <p :class="ui.status()" role="status">
        <icon-hugeicons-circle-check :class="ui.done()" aria-hidden="true" />
        <span>
          {{ ai.aiSetupOpenRouterSignedInTitle }}
          <span v-if="keyName" :class="ui.account()">{{ keyName }}</span>
        </span>
      </p>
      <AppButton size="xs" @click="signIn.leave()">{{ ai.aiSetupOpenRouterChange }}</AppButton>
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
        <AppButton
          v-if="signIn.status === 'waiting'"
          variant="outline"
          size="xs"
          @click="signIn.reopen()"
        >
          {{ ai.aiSetupOpenRouterReopen }}
        </AppButton>
        <AppButton size="xs" @click="signIn.cancel()">{{ common.cancel }}</AppButton>
      </div>
    </div>
    <AppButton
      v-else
      class="self-start"
      color="primary"
      variant="solid"
      :disabled="busy"
      @click="signIn.start()"
    >
      {{ ai.aiSetupOpenRouterSignIn }}
    </AppButton>
    <AppAlert v-if="failure" :heading="failure" tone="warning" />
    <p :class="ui.or()">{{ ai.aiSetupOpenRouterOrKey }}</p>
  </template>
</template>
