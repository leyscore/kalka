<script setup lang="ts">
import { AlertDialogAction, AlertDialogCancel } from 'reka-ui'
import { computed, ref, useTemplateRef, watch } from 'vue'

import { useI18n } from '@kalka/vue'

import { suggestedMCPConnectionDraft, type SuggestedMCPConnection } from '@/app/integrations/mcp'
import { useMCPConnectionForm } from '@/app/integrations/mcp/settings/form'
import { useMCPOAuthSignIn } from '@/app/integrations/mcp/settings/oauth'
import { useMCPConnectionSettings } from '@/app/integrations/mcp/settings/use'
import { useSettingsFormGuard } from '@/app/settings/navigation/use'
import { isTauri } from '@/app/tauri/env'
import SettingsPage from '@/components/settings/layout/SettingsPage.vue'
import AppButton from '@/components/ui/button/AppButton.vue'
import { AppAlertDialogRoot, AppDialogFooter, AppDialogHeader } from '@/components/ui/dialog'
import { settingsParts } from '@/theme/settings/layout'

import MCPConnectionEditor from './MCPConnectionEditor.vue'
import MCPConnectionsList from './MCPConnectionsList.vue'

/** The page of connections, until one is opened: its editor then takes the page over. */
const { automation, common, settings } = useI18n()
const editing = ref(false)
const deleting = ref(false)
const token = ref('')
const editor = useTemplateRef('editor')

const form = useMCPConnectionForm(settings, automation)
const { draft, errors } = form
const connection = useMCPConnectionSettings(draft, token, automation)
const { tokenStatus, error, saveResult, savedConnection } = connection
const oauth = useMCPOAuthSignIn(savedConnection)
const { status: oauthStatus, error: oauthError } = oauth

const busy = computed(() => connection.busy.value || form.isSubmitting.value)
const dirty = computed(
  () => form.dirty.value || token.value !== '' || connection.credentialCleared.value
)
useSettingsFormGuard({ dirty, busy, cancel: close }, editing)

/** The sign-in belongs to the saved server, so an address changed since has to be saved first. */
const savedAsDrafted = computed(() => {
  const saved = savedConnection.value
  return (
    saved?.authentication.type === 'oauth' &&
    saved.transport.type === 'streamable-http' &&
    saved.transport.url === draft.value.url.trim()
  )
})

watch(
  () => tokenStatus.value === 'configured' || token.value.trim() !== '',
  form.setCredentialReady,
  { immediate: true, flush: 'sync' }
)

function add(suggestion?: SuggestedMCPConnection): void {
  connection.startAdd(suggestion && suggestedMCPConnectionDraft(suggestion))
  editing.value = true
}

async function edit(id: string): Promise<void> {
  if (await connection.startEdit(id)) editing.value = true
}

function close(): void {
  connection.cancel()
  editing.value = false
}

const submit = form.handleSubmit(async () => {
  if ((await connection.save()) === 'saved') close()
})

async function save(): Promise<void> {
  if (busy.value) return
  await submit()
  await editor.value?.focusInvalid()
}

async function remove(): Promise<void> {
  if (await connection.remove()) close()
  deleting.value = false
}
</script>

<template>
  <MCPConnectionEditor
    v-if="editing"
    ref="editor"
    v-model:draft="draft"
    v-model:token="token"
    :token-status="tokenStatus"
    :busy="busy"
    :error="error"
    :save-result="saveResult"
    :field-errors="errors"
    :oauth-status="oauthStatus"
    :oauth-error="oauthError"
    :can-run-local="isTauri()"
    :saved="savedAsDrafted"
    @save="save"
    @cancel="close"
    @remove="deleting = true"
    @clear="connection.clearCredential"
    @sign-in="oauth.signIn"
    @sign-out="oauth.signOut"
    @blur-field="form.blur"
  />
  <SettingsPage v-else>
    <div :class="settingsParts()">
      <slot />
      <MCPConnectionsList :busy="busy" @add="add" @edit="edit" />
    </div>
  </SettingsPage>

  <AppAlertDialogRoot v-model:open="deleting">
    <AppDialogHeader
      :heading="automation.deleteConnection"
      :description="automation.deleteConnectionDescription"
      :show-close="false"
    />
    <AppDialogFooter>
      <AlertDialogCancel as-child>
        <AppButton>{{ common.cancel }}</AppButton>
      </AlertDialogCancel>
      <AlertDialogAction as-child>
        <AppButton color="error" variant="solid" :loading="busy" @click="remove">
          {{ automation.deleteConnection }}
        </AppButton>
      </AlertDialogAction>
    </AppDialogFooter>
  </AppAlertDialogRoot>
</template>
