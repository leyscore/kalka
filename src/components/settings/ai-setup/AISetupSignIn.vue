<script setup lang="ts">
import { tv } from 'tailwind-variants'
import { computed } from 'vue'

import { useI18n } from '@kalka/vue'

import type { OnboardingConnectionState } from '@/app/ai/models/settings/onboarding/connections'
import type { OnboardingAccess } from '@/app/ai/models/settings/onboarding/plan'
import type { OnboardingSignInStatus } from '@/app/ai/models/settings/onboarding/sign-in'
import { CHATGPT_USAGE_URL } from '@/app/ai/providers/chatgpt/oauth'
import { openExternalLink } from '@/app/shell/ui'
import AppButton from '@/components/ui/button/AppButton.vue'
import AppAlert from '@/components/ui/feedback/AppAlert.vue'
import theme from '@/theme/settings/ai-setup/flow'

/** Signing in to a provider instead of pasting a key, and the account it signed in to. */
const {
  providerID,
  account,
  status = 'idle',
  disabled = false
} = defineProps<{
  providerID: OnboardingAccess
  account: OnboardingConnectionState['account']
  status?: OnboardingSignInStatus
  disabled?: boolean
}>()
const emit = defineEmits<{ signIn: []; reopen: []; cancel: []; signOut: [] }>()
const { ai, common } = useI18n()
const styles = tv(theme)()

/** OpenAI is signed in to through ChatGPT, which spends the person's plan instead of a key. */
const chatGPT = computed(() => providerID === 'openai')
const labels = computed(() =>
  chatGPT.value
    ? {
        signIn: ai.value.aiSetupChatGPTSignIn,
        waiting: ai.value.aiSetupChatGPTWaiting,
        verifying: ai.value.aiSetupChatGPTVerifying,
        failed: ai.value.aiSetupChatGPTFailed,
        signedIn: ai.value.aiSetupChatGPTSignedInTitle
      }
    : {
        signIn: ai.value.aiSetupOpenRouterSignIn,
        waiting: ai.value.aiSetupOpenRouterWaiting,
        verifying: ai.value.aiSetupOpenRouterVerifying,
        failed: ai.value.aiSetupOpenRouterFailed,
        signedIn: ai.value.aiSetupOpenRouterSignedInTitle
      }
)
const accountDetail = computed(() => {
  if (!account?.label) return ''
  return chatGPT.value
    ? account.label
    : ai.value.aiSetupOpenRouterKeyLabel({ label: account.label })
})

const failure = computed(() => {
  if (status === 'blocked') return ai.value.aiSetupOpenRouterBlocked
  if (status === 'cancelled') return ai.value.aiSetupOpenRouterCancelled
  if (status === 'expired') return ai.value.aiSetupOpenRouterExpired
  if (status === 'failed') return labels.value.failed
  return null
})

function manageUsage(): void {
  void openExternalLink(CHATGPT_USAGE_URL)
}
</script>

<template>
  <template v-if="account">
    <div :class="styles.signIn()" data-slot="signed-in">
      <p role="status" :class="styles.signInStatus()">
        <icon-hugeicons-circle-check :class="styles.signedInIcon()" aria-hidden="true" />
        <span>
          {{ labels.signedIn }}
          <span v-if="accountDetail" :class="styles.signInDetail()">{{ accountDetail }}</span>
        </span>
      </p>
      <div :class="styles.signInActions()">
        <AppButton v-if="chatGPT" size="xs" variant="outline" @click="manageUsage">
          {{ ai.aiSetupChatGPTManageUsage }}
        </AppButton>
        <AppButton size="xs" @click="emit('signOut')">{{ ai.aiSetupOpenRouterChange }}</AppButton>
      </div>
    </div>
    <AppAlert v-if="account.freeTier" tone="warning" :heading="ai.aiSetupOpenRouterNoCredits" />
  </template>
  <template v-else>
    <div v-if="status === 'waiting' || status === 'verifying'" :class="styles.signIn()">
      <p role="status" :class="styles.signInStatus()">
        <icon-hugeicons-loading-03 :class="styles.spinner()" aria-hidden="true" />
        {{ status === 'waiting' ? labels.waiting : labels.verifying }}
      </p>
      <div :class="styles.signInActions()">
        <AppButton v-if="status === 'waiting'" size="xs" variant="outline" @click="emit('reopen')">
          {{ ai.aiSetupOpenRouterReopen }}
        </AppButton>
        <AppButton size="xs" @click="emit('cancel')">{{ common.cancel }}</AppButton>
      </div>
    </div>
    <AppButton
      v-else
      class="self-start"
      color="primary"
      variant="solid"
      :disabled="disabled"
      @click="emit('signIn')"
    >
      {{ labels.signIn }}
    </AppButton>
    <AppAlert v-if="failure" tone="warning" :heading="failure" />
    <p :class="styles.groupHeading()">{{ ai.aiSetupOpenRouterOrKey }}</p>
  </template>
</template>
