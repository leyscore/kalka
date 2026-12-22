<script setup lang="ts">
import { computed } from 'vue'

import { useI18n } from '@kalka/vue'

import { animationPreference } from '@/app/shell/motion'
import { useAppTheme } from '@/app/shell/theme'
import SettingsGroup from '@/components/settings/layout/SettingsGroup.vue'
import SettingsPage from '@/components/settings/layout/SettingsPage.vue'
import SettingsSection from '@/components/settings/layout/SettingsSection.vue'
import { settingsParts } from '@/theme/settings/layout'

import AppearanceMenu from './AppearanceMenu.vue'
import ThemePicker from './ThemePicker.vue'

/** Settings › Appearance: how Kalka looks and speaks on this device. */
const { availableLocales, locale, localeLabels, menu, setLocale, settings } = useI18n()
const { theme } = useAppTheme()

const languages = availableLocales.map((value) => ({ value, label: localeLabels[value] }))
const animations = computed(() => [
  { value: 'system' as const, label: settings.value.animationsSystem },
  { value: 'off' as const, label: settings.value.animationsOff }
])
</script>

<template>
  <SettingsPage>
    <div :class="settingsParts()" data-test-id="settings-appearance-panel">
      <SettingsSection>
        <template #title>{{ menu.theme }}</template>
        <template #description>{{ settings.themeDescription }}</template>
        <SettingsGroup><ThemePicker v-model="theme" /></SettingsGroup>
      </SettingsSection>
      <SettingsSection>
        <template #title>{{ menu.language }}</template>
        <template #description>{{ settings.languageDescription }}</template>
        <SettingsGroup>
          <AppearanceMenu
            :model-value="locale"
            :label="menu.language"
            :options="languages"
            data-test-id="settings-language"
            @update:model-value="setLocale"
          />
        </SettingsGroup>
      </SettingsSection>
      <SettingsSection>
        <template #title>{{ settings.motion }}</template>
        <template #description>{{ settings.motionDescription }}</template>
        <SettingsGroup>
          <AppearanceMenu
            v-model="animationPreference"
            :label="settings.animations"
            :options="animations"
          />
        </SettingsGroup>
      </SettingsSection>
    </div>
  </SettingsPage>
</template>
