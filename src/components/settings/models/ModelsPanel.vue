<script setup lang="ts">
import { computed, onMounted, onUnmounted, shallowRef, useTemplateRef, watch } from 'vue'

import { useAIMessages, useCommonMessages } from '@kalka/vue'

import { agentDiscovery } from '@/app/ai/agents/discovery'
import { openAISetup } from '@/app/ai/models/settings/onboarding/dialog'
import type { OnboardingAccess } from '@/app/ai/models/settings/onboarding/plan'
import {
  modelSettingsRequest,
  takeModelSettingsRequest,
  type ModelSettingsRequest
} from '@/app/ai/models/settings/request'
import { isUsable, useModelSettings } from '@/app/ai/models/settings/use'
import { AI_MODEL_ROLES } from '@/app/ai/models/types'
import { addKalkaAI, useKalkaAIForDesign } from '@/app/ai/providers/kalka/connect'
import ConnectAgent from '@/components/chat/connect/ConnectAgent.vue'
import SettingsGroup from '@/components/settings/layout/SettingsGroup.vue'
import SettingsPage from '@/components/settings/layout/SettingsPage.vue'
import SettingsSection from '@/components/settings/layout/SettingsSection.vue'
import AppButton from '@/components/ui/button/AppButton.vue'
import PanelDrillIn from '@/components/ui/panel/PanelDrillIn.vue'
import { settingsParts } from '@/theme/settings/layout'
import { modelConnection, modelDrillIn } from '@/theme/settings/models'

import ConnectProviders from './ConnectProviders.vue'
import ModelConnection from './ModelConnection.vue'
import ProfileEditor from './ProfileEditor.vue'
import RoleAssignments from './RoleAssignments.vue'

/** The AI Kalka works with: the ways to one, which model does what, and those still to connect. */
const ai = useAIMessages()
const common = useCommonMessages()
const { connections, designReady, refreshStatuses } = useModelSettings()
const ui = modelConnection()
const usable = computed(() =>
  connections.value
    .filter(({ readiness }) => isUsable(readiness))
    .map(({ provider }) => provider as string)
)
const noneReady = computed(() =>
  connections.value.every(({ readiness }) => readiness.startsWith('needs-'))
)

/** The provider being connected, in place of the editor. It outlives the closing slide. */
const connecting = shallowRef<OnboardingAccess | null>(null)
/** The model in the editor; one without an id is being added. It outlives the closing slide. */
const edited = shallowRef<Partial<ModelSettingsRequest>>({})
const editing = defineModel<boolean>('editing', { default: false })
const editor = useTemplateRef('editor')

function edit(model: Partial<ModelSettingsRequest>): void {
  connecting.value = null
  edited.value = model
  editing.value = true
}

function connect(provider: OnboardingAccess): void {
  connecting.value = provider
  editing.value = true
}

/** The workspace's own AI has nothing to paste; it designs only when no other model can. */
function connectKalkaAI(): void {
  if (designReady.value) addKalkaAI()
  else useKalkaAIForDesign()
}

function close(): void {
  editing.value = false
  void refreshStatuses()
}
// Which coding agents this computer can start, for the state beside each.
onMounted(() => {
  if (agentDiscovery.supported) void agentDiscovery.refresh()
})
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
      <SettingsPage v-if="connecting">
        <SettingsSection>
          <template #title>{{ ai.connectAITitle }}</template>
          <ConnectAgent
            :key="connecting"
            placement="settings"
            data-test-id="settings-connect"
            :provider="connecting"
            :keep-roles="designReady"
            @connected="close"
          />
        </SettingsSection>
      </SettingsPage>
      <ProfileEditor
        v-else
        :key="edited.profileId ?? 'new'"
        ref="editor"
        :profile-id="edited.profileId"
        :reason="edited.reason"
        @done="close"
        @deleted="close"
      />
    </template>

    <SettingsPage>
      <div :class="settingsParts()">
        <SettingsSection>
          <template #title>{{ ai.connectionsTitle }}</template>
          <template #description>{{ ai.connectionsDescription }}</template>
          <template #actions>
            <AppButton variant="outline" data-test-id="settings-add-model" @click="edit({})">
              <template #leading><icon-hugeicons-plus class="size-3" /></template>
              {{ ai.addModel }}
            </AppButton>
          </template>
          <p v-if="noneReady" :class="ui.empty()" data-test-id="settings-models-empty">
            {{ ai.modelsEmpty }}
          </p>
          <SettingsGroup data-test-id="settings-model-list">
            <ModelConnection
              v-for="connection in connections"
              :key="connection.id"
              :connection="connection"
              @edit="edit({ profileId: $event })"
            />
          </SettingsGroup>
        </SettingsSection>

        <SettingsSection>
          <template #title>{{ ai.defaultModelsTitle }}</template>
          <template #description>{{ ai.defaultModelsDescription }}</template>
          <RoleAssignments :roles="AI_MODEL_ROLES" />
        </SettingsSection>

        <SettingsSection>
          <template #title>{{ ai.connectAITitle }}</template>
          <template #description>{{ ai.connectAIDescription }}</template>
          <template #actions>
            <AppButton
              color="primary"
              variant="link"
              size="xs"
              data-test-id="settings-run-ai-setup"
              @click="openAISetup()"
            >
              <template #leading><icon-hugeicons-sparkles class="size-3" /></template>
              {{ ai.aiSetupRun }}
            </AppButton>
          </template>
          <ConnectProviders
            :connected="usable"
            @connect="connect"
            @connect-kalka="connectKalkaAI"
          />
        </SettingsSection>
        <slot />
      </div>
    </SettingsPage>
  </PanelDrillIn>
</template>
