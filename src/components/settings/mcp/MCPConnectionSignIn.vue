<script setup lang="ts">
import { computed } from 'vue'

import { useAutomationMessages } from '@kalka/vue'

import type { MCPOAuthStatus } from '@/app/integrations/mcp/settings/oauth'
import SettingsGroup from '@/components/settings/layout/SettingsGroup.vue'
import SettingsRow from '@/components/settings/layout/SettingsRow.vue'
import AppButton from '@/components/ui/button/AppButton.vue'

/** Signs in to a server in the browser, once its connection is saved. */
const { status, saved, canSignIn, busy } = defineProps<{
  status: MCPOAuthStatus
  /** The connection is saved as it stands in the editor. */
  saved: boolean
  /** Only the desktop app can receive the answer. */
  canSignIn: boolean
  busy: boolean
}>()
const emit = defineEmits<{ signIn: []; signOut: [] }>()
const automation = useAutomationMessages()
const signedIn = computed(() => status === 'signed-in')
</script>

<template>
  <SettingsGroup>
    <SettingsRow
      :label="signedIn ? automation.oauthSignedIn : automation.oauthSignedOut"
      :description="saved ? automation.oauthHint : automation.oauthSaveFirst"
    >
      <AppButton
        v-if="signedIn"
        size="xs"
        variant="outline"
        :disabled="busy"
        @click="emit('signOut')"
      >
        {{ automation.oauthSignOut }}
      </AppButton>
      <AppButton
        v-else
        size="xs"
        color="primary"
        variant="solid"
        data-test-id="mcp-oauth-sign-in"
        :loading="status === 'signing-in'"
        :disabled="busy || !saved || !canSignIn"
        @click="emit('signIn')"
      >
        {{ status === 'signing-in' ? automation.oauthSigningIn : automation.oauthSignIn }}
      </AppButton>
    </SettingsRow>
  </SettingsGroup>
</template>
