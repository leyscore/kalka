<script setup lang="ts">
import { computed, ref, useTemplateRef } from 'vue'

import { HARNESS_PROVIDER_ID, type AIProviderID } from '@kalka/core/constants'
import { useI18n } from '@kalka/vue'

import { usePiSetup } from '@/app/ai/agents/setup'
import { useModelProfileFeedback } from '@/app/ai/models/settings/profile-editor/feedback'
import { CUSTOM_MODEL } from '@/app/ai/models/settings/profile-editor/selection'
import { useModelProfileEditor } from '@/app/ai/models/settings/profile-editor/use'
import type { ModelSettingsReason } from '@/app/ai/models/settings/request'
import { supportsThinkingLevel } from '@/app/ai/models/thinking'
import { useSettingsFormGuard } from '@/app/settings/navigation/use'
import PiSetup from '@/components/settings/agents/PiSetup.vue'
import SettingsField from '@/components/settings/form/SettingsField.vue'
import SettingsForm from '@/components/settings/form/SettingsForm.vue'
import SettingsFormPart from '@/components/settings/form/SettingsFormPart.vue'
import SettingsKeyField from '@/components/settings/form/SettingsKeyField.vue'
import SettingsTextField from '@/components/settings/form/SettingsTextField.vue'
import { useValidated } from '@/components/settings/form/validated'
import SettingsSaveFeedback from '@/components/settings/layout/SettingsSaveFeedback.vue'
import SettingsSection from '@/components/settings/layout/SettingsSection.vue'
import ProviderSelect from '@/components/settings/provider-select/ProviderSelect.vue'
import ProviderConnectionTestButton from '@/components/settings/provider/ProviderConnectionTestButton.vue'
import AppButton from '@/components/ui/button/AppButton.vue'
import { AppConfirmationDialog } from '@/components/ui/dialog'
import AppAlert from '@/components/ui/feedback/AppAlert.vue'
import AppCombobox from '@/components/ui/select/AppCombobox.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'
import { settingsFields } from '@/theme/settings/form'

import ProfileAdvanced from './ProfileAdvanced.vue'

/** One model: what it is called, who runs it, and how Kalka connects to it. */
const { profileId, reason } = defineProps<{
  profileId?: string
  /** The chat sent the person here because the provider refused the saved key. */
  reason?: ModelSettingsReason
}>()
const emit = defineEmits<{ done: []; deleted: [] }>()
const { ai, common, settings } = useI18n()

const key = ref('')
const editor = useModelProfileEditor(profileId, key, ai)
const { draft, model, connection, failure, canDelete } = editor
const { kind, providerDef, isCustom, modelOptions, modelName, knownCapabilities, outputTokens } =
  model
const { test, hasSavedKey } = connection
const { errors, blur, validate } = useModelProfileFeedback(editor, key, settings)

const busy = computed(() => editor.busy.value || test.value.status === 'testing')
useSettingsFormGuard({ dirty: editor.dirty, busy, cancel: () => emit('done') })

const form = useTemplateRef('form')
const name = useTemplateRef('name')
const whenValid = useValidated(form, busy, validate)
defineExpose({ focus: () => name.value?.focus({ preventScroll: true }) })

/** An agent brings its own model and sign-in. Pi brings its sign-in, and a model if none is typed. */
const isAgent = computed(() => kind.value === 'acp')
const isPi = computed(() => kind.value === 'harness')
const pi = usePiSetup(isPi)
const { state: piState } = pi

const advanced = ref(draft.customModelID.trim() !== '')
const deleting = ref(false)

function chooseProvider(id: AIProviderID): void {
  editor.updateProvider(id)
  advanced.value = id === HARNESS_PROVIDER_ID
}

function chooseModel(id: string): void {
  editor.updateModel(id)
  // Nothing is known of a model typed by hand, so what it can do is asked right below.
  if (id === CUSTOM_MODEL) advanced.value = true
}

function save(): Promise<void> {
  return whenValid('save', async () => {
    if (await editor.save()) emit('done')
  })
}

async function remove(): Promise<void> {
  if (!(await editor.remove())) return
  deleting.value = false
  emit('deleted')
}
</script>

<template>
  <SettingsForm
    ref="form"
    data-test-id="settings-model-editor"
    :busy="busy"
    :save-label="ai.saveModel"
    @save="save"
    @cancel="emit('done')"
  >
    <SettingsSection>
      <template #title>{{ profileId ? ai.editModel : ai.addModel }}</template>
      <template #description>{{ ai.modelEditorDescription }}</template>
      <AppAlert
        v-if="reason === 'reconnect'"
        tone="warning"
        :heading="ai.modelReconnectHeading"
        :description="ai.modelReconnectDescription"
        data-test-id="settings-model-reconnect"
      />
      <fieldset :disabled="busy" :class="settingsFields({ gap: 'tight' })">
        <SettingsTextField
          ref="name"
          v-model="draft.name"
          :label="ai.modelName"
          :hint="settings.modelNameHint"
          :placeholder="modelName"
          :error="errors.name"
          @blur="blur('name')"
        />
        <SettingsField :label="ai.provider">
          <ProviderSelect
            :model-value="draft.providerID"
            :aria-label="ai.provider"
            data-test-id="settings-model-provider"
            @update:model-value="chooseProvider"
          />
        </SettingsField>
        <div v-if="piState" class="flex flex-col gap-2" data-test-id="settings-pi-setup">
          <PiSetup
            :setup="piState"
            @check="pi.refresh()"
            @install-companion="pi.installCompanion()"
            @install-bridge="pi.installBridge()"
          />
        </div>

        <template v-if="!isAgent">
          <SettingsFormPart>{{ ai.modelConfiguration }}</SettingsFormPart>
          <SettingsField
            v-if="modelOptions.length && !isPi"
            v-slot="{ control }"
            :label="ai.modelID"
            :error="errors.modelID"
            @blur="blur('modelID')"
          >
            <AppCombobox
              v-bind="control"
              :model-value="isCustom ? CUSTOM_MODEL : draft.modelID"
              :options="modelOptions"
              :label="ai.modelID"
              :placeholder="ai.selectModel"
              :search-placeholder="ai.searchModels"
              :empty-label="common.noResults"
              @update:model-value="chooseModel(String($event))"
            />
          </SettingsField>
          <SettingsTextField
            v-if="isCustom && providerDef.supportsCustomModel"
            v-model="draft.customModelID"
            data-test-id="provider-settings-custom-model"
            :label="ai.customModelID"
            :hint="isPi ? ai.piModelHint : settings.modelIDHint"
            :placeholder="isPi ? (piState?.defaultModel ?? 'provider/model') : 'e.g. llama-3.3-70b'"
            :error="errors.customModelID"
            @blur="blur('customModelID')"
          />

          <SettingsFormPart>{{ ai.connectionSettings }}</SettingsFormPart>
          <SettingsTextField
            v-if="providerDef.supportsCustomBaseURL"
            v-model="draft.customBaseURL"
            placeholder="http://localhost:11434/v1"
            :label="ai.baseURL"
            :hint="ai.compatibleBaseURLHint"
            :error="errors.baseURL"
            @blur="blur('baseURL')"
          />
          <SettingsField v-if="draft.providerID === 'openai-compatible'" :label="ai.apiType">
            <AppSelect
              v-model="draft.customAPIType"
              :label="ai.apiType"
              :options="[
                { value: 'completions', label: ai.completions },
                { value: 'responses', label: ai.responses }
              ]"
            />
          </SettingsField>
          <SettingsKeyField
            v-model="key"
            :label="ai.apiKey"
            :saved="hasSavedKey"
            :hint="settings.optionalCredentialHint"
            :placeholder="providerDef.keyPlaceholder"
            :key-u-r-l="providerDef.keyURL"
            :error="errors.credential"
            @clear="editor.removeKey"
            @blur="blur('credential')"
          />
          <ProviderConnectionTestButton
            v-if="!isPi"
            :status="test.status"
            :reason="'reason' in test ? test.reason : null"
            :disabled="busy"
            @test="whenValid('test', connection.runTest)"
          />
          <ProfileAdvanced
            v-model:open="advanced"
            v-model:capabilities="draft.capabilities"
            v-model:thinking="draft.thinkingLevel"
            v-model:permission="draft.harnessPermissionMode"
            :known="knownCapabilities"
            :thinks="supportsThinkingLevel(draft.providerID)"
            :asks-permission="isPi"
            :output-tokens="outputTokens"
          />
        </template>

        <SettingsSaveFeedback :error="failure?.message" :result="failure?.result" />
      </fieldset>
    </SettingsSection>
    <template #remove>
      <AppButton v-if="canDelete" color="error" :disabled="busy" @click="deleting = true">
        {{ ai.deleteModel }}
      </AppButton>
    </template>
  </SettingsForm>

  <AppConfirmationDialog
    v-model:open="deleting"
    tone="danger"
    data-test-id="delete-model-dialog"
    :heading="ai.deleteModel"
    :description="ai.deleteModelDescription"
    :cancel-label="common.cancel"
    :confirm-label="ai.deleteModel"
    @confirm="remove"
  />
</template>
