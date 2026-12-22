<script setup lang="ts">
import { computed, onUnmounted, shallowRef, useTemplateRef, watch } from 'vue'

import { useAIMessages, useCommonMessages } from '@kalka/vue'

import { openAISetup } from '@/app/ai/models/settings/onboarding/dialog'
import {
  modelSettingsRequest,
  takeModelSettingsRequest,
  type ModelSettingsRequest
} from '@/app/ai/models/settings/request'
import { useModelSettings } from '@/app/ai/models/settings/use'
import ConnectAgent from '@/components/chat/connect/ConnectAgent.vue'
import SettingsDisclosure from '@/components/settings/layout/SettingsDisclosure.vue'
import SettingsPage from '@/components/settings/layout/SettingsPage.vue'
import SettingsSection from '@/components/settings/layout/SettingsSection.vue'
import AppButton from '@/components/ui/button/AppButton.vue'
import PanelDrillIn from '@/components/ui/panel/PanelDrillIn.vue'
import { settingsParts } from '@/theme/settings/layout'
import { modelDrillIn, modelList } from '@/theme/settings/models'

import ModelRow from './ModelRow.vue'
import ProfileEditor from './ProfileEditor.vue'
import RoleAssignments from './RoleAssignments.vue'

/** The AI Kalka works with: connect one, list them all, and say which does what. */
const ai = useAIMessages()
const common = useCommonMessages()
const { models, refreshStatuses } = useModelSettings()
const ui = modelList()
const noneReady = computed(() =>
  models.value.every(({ readiness }) => readiness === 'needs-key' || readiness === 'needs-address')
)

/** The model in the editor; one without an id is being added. It outlives the closing slide. */
const edited = shallowRef<Partial<ModelSettingsRequest>>({})
const editing = defineModel<boolean>('editing', { default: false })
const editor = useTemplateRef('editor')

function edit(model: Partial<ModelSettingsRequest>): void {
  edited.value = model
  editing.value = true
}

function close(): void {
  editing.value = false
  void refreshStatuses()
}
onUnmounted(() => {
  editing.value = false
})

/** Someone who opens a model came to change it, so they land in its name and not on Back. */
function focusName(event: Event): void {
  if (!editor.value) return
  event.preventDefault()
  editor.value.focus()
}

// The chat can ask for one model, such as the one whose key was refused.
watch(
  modelSettingsRequest,
  () => {
    const request = takeModelSettingsRequest()
    if (request) edit(request)
  },
  { immediate: true }
)
</script>

<template>
  <PanelDrillIn
    :open="editing"
    :back="common.back"
    :parent="ai.modelsTitle"
    :ui="modelDrillIn"
    @back="close"
    @open-auto-focus="focusName"
  >
    <template #detail>
      <ProfileEditor
        :key="edited.profileId ?? 'new'"
        ref="editor"
        :profile-id="edited.profileId"
        :reason="edited.reason"
        @done="close"
        @deleted="close"
      />
    </template>

    <SettingsPage>
      <div :class="settingsParts({ gap: 'roomy' })">
        <SettingsSection>
          <template #title>{{ ai.connectAITitle }}</template>
          <template #description>{{ ai.connectAIDescription }}</template>
          <ConnectAgent placement="settings" data-test-id="settings-connect" />
          <AppButton
            class="self-start"
            color="primary"
            variant="link"
            size="xs"
            data-test-id="settings-run-ai-setup"
            @click="openAISetup()"
          >
            <template #leading><icon-hugeicons-sparkles class="size-3" /></template>
            {{ ai.aiSetupRun }}
          </AppButton>
        </SettingsSection>

        <SettingsSection>
          <template #title>{{ ai.yourModels }}</template>
          <template #description>{{ ai.yourModelsDescription }}</template>
          <template #actions>
            <AppButton variant="outline" data-test-id="settings-add-model" @click="edit({})">
              <template #leading><icon-hugeicons-plus class="size-3" /></template>
              {{ ai.addModel }}
            </AppButton>
          </template>
          <p v-if="noneReady" :class="ui.empty()" data-test-id="settings-models-empty">
            {{ ai.modelsEmpty }}
          </p>
          <div :class="ui.root()" data-test-id="settings-model-list">
            <ModelRow
              v-for="model in models"
              :key="model.id"
              :model="model"
              @click="edit({ profileId: model.id })"
            />
          </div>
        </SettingsSection>

        <SettingsSection>
          <template #title>{{ ai.mainModelTitle }}</template>
          <template #description>{{ ai.mainModelDescription }}</template>
          <RoleAssignments :roles="['design']" />
          <SettingsDisclosure data-test-id="settings-model-per-task">
            <template #label>{{ ai.perTaskModels }}</template>
            <RoleAssignments :roles="['review', 'fast', 'vision']" />
          </SettingsDisclosure>
        </SettingsSection>
        <slot />
      </div>
    </SettingsPage>
  </PanelDrillIn>
</template>
