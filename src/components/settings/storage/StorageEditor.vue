<script setup lang="ts">
import { computed, shallowRef, useTemplateRef } from 'vue'

import { useSettingsMessages, useStorageMessages } from '@kalka/vue'

import { useNotificationMessages } from '@/app/i18n/notifications'
import { useStorageSettingsFeedback } from '@/app/integrations/storage/settings/feedback'
import type { useStorageSettings } from '@/app/integrations/storage/settings/use'
import SettingsForm from '@/components/settings/form/SettingsForm.vue'
import SettingsKeyField from '@/components/settings/form/SettingsKeyField.vue'
import SettingsTextField from '@/components/settings/form/SettingsTextField.vue'
import TestConnectionButton from '@/components/settings/form/TestConnectionButton.vue'
import { useValidated } from '@/components/settings/form/validated'
import SettingsSaveFeedback from '@/components/settings/layout/SettingsSaveFeedback.vue'
import SettingsSection from '@/components/settings/layout/SettingsSection.vue'
import AppAlert from '@/components/ui/feedback/AppAlert.vue'
import { settingsFields } from '@/theme/settings/form'

/** Where the bucket is and the keys that open it, tried from here before they are saved. */
const { connection } = defineProps<{ connection: ReturnType<typeof useStorageSettings> }>()
const emit = defineEmits<{ done: []; cancel: [] }>()
const settings = useSettingsMessages()
const storage = useStorageMessages()
const notifications = useNotificationMessages()

const {
  provider,
  preferenceDrafts: preferences,
  credentialDrafts: secrets,
  credentialStatuses,
  operation,
  busy,
  error,
  saveResult
} = connection
const { errors, blur, validate } = useStorageSettingsFeedback(connection, settings)
const form = useTemplateRef('form')
const whenValid = useValidated(form, busy, validate)
const reached = shallowRef<boolean | null>(null)

/** The words of the fields Kalka knows; a provider's other fields go by their id. */
const names = computed((): Partial<Record<string, string>> => ({
  endpoint: storage.value.endpoint,
  bucket: storage.value.bucket,
  region: storage.value.region,
  'access-key-id': storage.value.accessKeyID,
  'secret-access-key': storage.value.secretAccessKey
}))

function save(): Promise<void> {
  return whenValid('save', async () => {
    if ((await connection.save()) === 'saved') emit('done')
  })
}

function test(): Promise<void> {
  reached.value = null
  return whenValid('test', async () => {
    const result = await connection.testConnection()
    if (result) reached.value = result.ok
  })
}
</script>

<template>
  <SettingsForm
    ref="form"
    data-test-id="settings-storage-panel"
    :busy="busy"
    :testing="operation === 'test'"
    @save="save"
    @cancel="emit('cancel')"
  >
    <SettingsSection>
      <template #title>{{ settings.storage }}</template>
      <template #description>{{ settings.saveChangesDescription }}</template>
      <fieldset :disabled="busy" :class="settingsFields({ gap: 'wide' })">
        <SettingsTextField
          v-for="field in provider.preferenceFields"
          :key="field.id"
          :model-value="preferences[field.id] ?? ''"
          size="md"
          tone="panel"
          :type="field.kind"
          :label="names[field.id] ?? field.id"
          :placeholder="field.placeholder"
          :hint="field.kind === 'url' ? settings.baseURLHint : field.placeholder"
          :error="errors[field.id]"
          @update:model-value="preferences[field.id] = $event"
          @blur="blur(field.id)"
        />
        <SettingsKeyField
          v-for="field in provider.credentialFields"
          :key="field.id"
          :model-value="secrets[field.id] ?? ''"
          size="md"
          tone="panel"
          autocomplete="new-password"
          :input-id="`storage-${field.id}`"
          :label="names[field.id] ?? field.id"
          :saved="credentialStatuses[field.id] === 'configured'"
          :hint="field.placeholder"
          :placeholder="field.placeholder"
          :error="errors[`credential:${field.id}`]"
          @update:model-value="secrets[field.id] = $event"
          @clear="connection.clearCredential(field.id)"
          @blur="blur(`credential:${field.id}`)"
        />
      </fieldset>
      <TestConnectionButton
        class="self-start"
        data-test-id="settings-storage-test"
        :testing="operation === 'test'"
        :disabled="busy"
        @click="test"
      />
      <AppAlert
        v-if="reached !== null"
        :tone="reached ? 'success' : 'error'"
        :heading="reached ? notifications.storageConnected : settings.connectionFailed"
      />
      <SettingsSaveFeedback :error="error" :result="saveResult" />
    </SettingsSection>
  </SettingsForm>
</template>
