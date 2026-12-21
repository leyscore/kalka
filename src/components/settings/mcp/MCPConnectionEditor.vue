<script setup lang="ts">
import { computed, useTemplateRef } from 'vue'

import { useAutomationMessages, useI18n } from '@kalka/vue'

import { mcpAuthenticationTypes, type MCPConnectionDraft } from '@/app/integrations/mcp'
import type {
  MCPConnectionField,
  MCPConnectionFieldErrors
} from '@/app/integrations/mcp/settings/form'
import type { MCPOAuthStatus } from '@/app/integrations/mcp/settings/oauth'
import type { CredentialStatus } from '@/app/settings/credentials/types'
import type { SettingsSaveResult } from '@/app/settings/save-result'
import SettingsField from '@/components/settings/form/SettingsField.vue'
import SettingsForm from '@/components/settings/form/SettingsForm.vue'
import SettingsKeyField from '@/components/settings/form/SettingsKeyField.vue'
import SettingsTextField from '@/components/settings/form/SettingsTextField.vue'
import SettingsGroup from '@/components/settings/layout/SettingsGroup.vue'
import SettingsRow from '@/components/settings/layout/SettingsRow.vue'
import SettingsSaveFeedback from '@/components/settings/layout/SettingsSaveFeedback.vue'
import SettingsSection from '@/components/settings/layout/SettingsSection.vue'
import AppButton from '@/components/ui/button/AppButton.vue'
import AppAlert from '@/components/ui/feedback/AppAlert.vue'
import AppTextarea from '@/components/ui/input/AppTextarea.vue'
import SegmentedControl from '@/components/ui/select/SegmentedControl.vue'
import AppSwitch from '@/components/ui/toggle/AppSwitch.vue'
import { settingsFields } from '@/theme/settings/form'

import MCPConnectionSignIn from './MCPConnectionSignIn.vue'

/** A connection to an MCP server: where it is or how it starts, and how Kalka signs in to it. */
const {
  tokenStatus,
  busy,
  error,
  saveResult,
  fieldErrors = {},
  oauthStatus = 'signed-out',
  oauthError = '',
  canRunLocal = false,
  saved = false
} = defineProps<{
  tokenStatus: CredentialStatus
  busy: boolean
  error: string
  saveResult?: SettingsSaveResult | null
  fieldErrors?: MCPConnectionFieldErrors
  oauthStatus?: MCPOAuthStatus
  oauthError?: string
  /** This is the desktop app, which can start a server on this computer. */
  canRunLocal?: boolean
  /** The connection is saved as it stands here, so it can sign in. */
  saved?: boolean
}>()
const draft = defineModel<MCPConnectionDraft>('draft', { required: true })
const token = defineModel<string>('token', { required: true })
const emit = defineEmits<{
  cancel: []
  save: []
  remove: []
  clear: []
  signIn: []
  signOut: []
  blurField: [field: MCPConnectionField]
}>()

const automation = useAutomationMessages()
const { credentials, settings } = useI18n()
const form = useTemplateRef('form')
defineExpose({ focusInvalid: () => form.value?.focusInvalid() })

/** An address or a command is typed as it is: nothing should capitalize or correct it. */
const VERBATIM = {
  autocomplete: 'off',
  autocapitalize: 'off',
  spellcheck: false
}

const remote = computed(() => draft.value.transportType === 'streamable-http')
const hasSecret = computed(() => tokenStatus === 'configured')
const transports = computed(() => [
  { value: 'streamable-http' as const, label: automation.value.transportHTTP },
  { value: 'stdio' as const, label: automation.value.transportStdio, disabled: !canRunLocal }
])
const signIns = computed(() => {
  const labels = {
    none: automation.value.authenticationNone,
    bearer: automation.value.authenticationBearer,
    oauth: automation.value.authenticationOAuth,
    env: automation.value.authenticationEnv
  }
  return mcpAuthenticationTypes(draft.value.transportType).map((value) => ({
    value,
    label: labels[value]
  }))
})

/** The way to sign in stays when the other kind of server has it too. */
function setTransport(value: string): void {
  const chosen = transports.value.find((transport) => transport.value === value)
  if (!chosen) return
  draft.value.transportType = chosen.value
  if (!signIns.value.some((way) => way.value === draft.value.authenticationType)) {
    draft.value.authenticationType = 'none'
  }
}

function setSignIn(value: string): void {
  const chosen = signIns.value.find((way) => way.value === value)
  if (chosen) draft.value.authenticationType = chosen.value
}
</script>

<template>
  <SettingsForm ref="form" :busy="busy" @save="emit('save')" @cancel="emit('cancel')">
    <SettingsSection>
      <template #title>
        {{ draft.id ? automation.editConnection : automation.addServerConnection }}
      </template>
      <template #description>{{ automation.connectionEditorDescription }}</template>
      <fieldset :disabled="busy" :class="settingsFields({ gap: 'tight' })">
        <SettingsTextField
          v-model="draft.name"
          size="md"
          tone="panel"
          autocomplete="off"
          :label="automation.connectionName"
          :hint="automation.connectionNameHint"
          :error="fieldErrors.name"
          @blur="emit('blurField', 'name')"
        />
        <SettingsField :label="automation.serverType">
          <SegmentedControl
            :model-value="draft.transportType"
            :options="transports"
            :label="automation.serverType"
            @update:model-value="setTransport"
          />
        </SettingsField>
        <SettingsTextField
          v-if="remote"
          v-model="draft.url"
          v-bind="VERBATIM"
          type="url"
          size="md"
          tone="panel"
          placeholder="https://example.com/mcp"
          :label="automation.serverURL"
          :hint="automation.serverURLHint"
          :error="fieldErrors.url"
          @blur="emit('blurField', 'url')"
        />
        <SettingsTextField
          v-else
          v-model="draft.command"
          v-bind="VERBATIM"
          size="md"
          tone="panel"
          class="font-mono"
          placeholder="npx -y @notionhq/notion-mcp-server"
          :label="automation.serverCommand"
          :hint="canRunLocal ? automation.serverCommandHint : automation.localServersDesktopOnly"
          :error="fieldErrors.command"
          @blur="emit('blurField', 'command')"
        />
        <SettingsGroup>
          <SettingsRow :label="automation.enableConnection">
            <AppSwitch
              v-model="draft.enabled"
              :label="automation.enableConnection"
              :disabled="busy"
            />
          </SettingsRow>
        </SettingsGroup>

        <SettingsField :label="automation.connectionAuthentication">
          <SegmentedControl
            :model-value="draft.authenticationType"
            :options="signIns"
            :label="automation.connectionAuthentication"
            @update:model-value="setSignIn"
          />
        </SettingsField>
        <SettingsKeyField
          v-if="draft.authenticationType === 'bearer'"
          v-model="token"
          input-id="mcp-bearer-token"
          :label="automation.bearerToken"
          :saved="hasSecret"
          :hint="automation.bearerTokenRequired"
          :placeholder="automation.bearerTokenPlaceholder"
          :error="fieldErrors.credential"
          @clear="emit('clear')"
          @blur="emit('blurField', 'credential')"
        />
        <SettingsField
          v-else-if="draft.authenticationType === 'env'"
          v-slot="{ control }"
          :label="automation.environment"
          :hint="hasSecret ? settings.savedCredentialHint : automation.environmentHint"
          :error="fieldErrors.credential"
          @blur="emit('blurField', 'credential')"
        >
          <AppTextarea
            v-bind="{ ...VERBATIM, ...control }"
            v-model="token"
            class="font-mono"
            :rows="3"
            :aria-label="automation.environment"
            :placeholder="hasSecret ? credentials.savedReplace : 'API_KEY=…'"
          />
        </SettingsField>
        <MCPConnectionSignIn
          v-else-if="draft.authenticationType === 'oauth'"
          :status="oauthStatus"
          :saved="saved"
          :can-sign-in="canRunLocal"
          :busy="busy"
          @sign-in="emit('signIn')"
          @sign-out="emit('signOut')"
        />
        <AppAlert v-if="oauthError" tone="error" :heading="oauthError" />
      </fieldset>
      <SettingsSaveFeedback :error="error" :result="saveResult" />
    </SettingsSection>
    <template #remove>
      <AppButton
        v-if="draft.id"
        class="mr-auto"
        color="error"
        variant="link"
        :disabled="busy"
        @click="emit('remove')"
      >
        {{ automation.deleteConnection }}
      </AppButton>
    </template>
  </SettingsForm>
</template>
