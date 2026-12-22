<script setup lang="ts">
import { computed } from 'vue'

import { useI18n } from '@kalka/vue'

import { recoveryEnabled, setRecoveryEnabled } from '@/app/document/recovery/preferences'
import {
  appPreferences,
  updateReduceAgentAnimations,
  updateWorkflowFocus
} from '@/app/settings/preferences/store'
import { animationPreference } from '@/app/shell/motion'
import { useAppTheme } from '@/app/shell/theme'
import CredentialSettingsSection from '@/components/settings/credentials/CredentialSettingsSection.vue'
import SettingsGroup from '@/components/settings/layout/SettingsGroup.vue'
import SettingsPage from '@/components/settings/layout/SettingsPage.vue'
import SettingsSection from '@/components/settings/layout/SettingsSection.vue'
import SettingsSwitch from '@/components/settings/layout/SettingsSwitch.vue'
import { settingsLine } from '@/theme/settings/layout'

import AppearanceMenu from './AppearanceMenu.vue'
import NudgeAmount from './NudgeAmount.vue'
import PreferenceToggles from './PreferenceToggles.vue'
import ThemePicker from './ThemePicker.vue'
import { usePreferenceToggles } from './toggles'
import WorkflowFocusRule from './WorkflowFocusRule.vue'

/** Settings › Preferences: how Kalka looks and behaves for this person, on this device. */
const { availableLocales, locale, localeLabels, menu, recovery, setLocale, settings } = useI18n()
const { theme } = useAppTheme()
const { agentWork, snapping, drawing } = usePreferenceToggles()
const line = settingsLine({ kind: 'switch' })

const languages = availableLocales.map((value) => ({ value, label: localeLabels[value] }))
const animations = computed(() => [
  { value: 'system' as const, label: settings.value.animationsSystem },
  { value: 'off' as const, label: settings.value.animationsOff }
])
const focusDescription = computed(
  () =>
    ({
      design: settings.value.workflowFocusDesignDescription,
      balanced: settings.value.workflowFocusBalancedDescription,
      ai: settings.value.workflowFocusAIDescription
    })[appPreferences.value.workflow.focus]
)
</script>

<template>
  <SettingsPage>
    <section class="flex flex-col gap-6" data-test-id="settings-general-panel">
      <SettingsSection>
        <template #title>{{ settings.appearance }}</template>
        <SettingsGroup><ThemePicker v-model="theme" /></SettingsGroup>
        <SettingsGroup>
          <AppearanceMenu
            :model-value="locale"
            :label="menu.language"
            :options="languages"
            data-test-id="settings-language"
            @update:model-value="setLocale"
          />
          <AppearanceMenu
            v-model="animationPreference"
            :label="settings.animations"
            :options="animations"
          />
          <SettingsSwitch
            :model-value="appPreferences.appearance.reduceAgentAnimations"
            :label="settings.reduceAgentAnimations"
            :description="settings.reduceAgentAnimationsDescription"
            data-test-id="settings-reduce-agent-animations"
            @update:model-value="updateReduceAgentAnimations"
          />
        </SettingsGroup>
      </SettingsSection>

      <SettingsSection>
        <template #title>{{ settings.workflow }}</template>
        <SettingsGroup>
          <div class="flex flex-col gap-3 px-4 py-3">
            <span>
              <span :class="line.title()">{{ settings.workflowFocus }}</span>
              <span :class="line.description()">{{ focusDescription }}</span>
            </span>
            <WorkflowFocusRule
              :model-value="appPreferences.workflow.focus"
              @update:model-value="updateWorkflowFocus"
            />
          </div>
        </SettingsGroup>
        <PreferenceToggles :toggles="agentWork()" />
      </SettingsSection>

      <SettingsSection>
        <template #title>{{ settings.editing }}</template>
        <template #description>{{ settings.snappingDescription }}</template>
        <PreferenceToggles :toggles="snapping()" />
        <p class="text-[11px] text-muted">{{ settings.temporaryDisableSnappingHint }}</p>
        <PreferenceToggles :toggles="drawing()"><NudgeAmount /></PreferenceToggles>
      </SettingsSection>

      <SettingsSection>
        <template #title>{{ recovery.settingsTitle }}</template>
        <SettingsGroup>
          <SettingsSwitch
            :model-value="recoveryEnabled"
            :label="recovery.preserveUnsavedWork"
            :description="recovery.preserveUnsavedWorkDescription"
            data-test-id="settings-recovery-enabled"
            @update:model-value="setRecoveryEnabled"
          />
        </SettingsGroup>
      </SettingsSection>

      <CredentialSettingsSection />
    </section>
  </SettingsPage>
</template>
